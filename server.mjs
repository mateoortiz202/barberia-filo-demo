// =====================================================================
// server.mjs — Backend de la demo de barbería (Node puro, sin frameworks).
//
// Una sola agenda, tres canales:
//   Web (chat con IA)   POST /api/chat        { sesion?, mensaje }
//   Web (formulario)    GET  /api/disponibilidad?fecha&servicio&barbero
//                       POST /api/reservar    { fecha, hora, servicio_id, barbero_id?, nombre, telefono }
//   WhatsApp            GET|POST /webhook     (API oficial de Meta)
//   Panel del barbero   GET  /api/panel?fecha (cabecera x-clave-panel)
//   Datos del negocio   GET  /api/negocio
//   Simulador de WhatsApp (solo pruebas, WA_SIMULADOR=1): POST /api/wa-simulado
//
// El servidor no depende de un modelo concreto: usa el proveedor de la
// variable IA (groq | claude | simulado).
// =====================================================================
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as agenda from "./agenda.mjs";
import { construirSystem } from "./prompt.mjs";
import { definiciones, crearEjecutor } from "./herramientas.mjs";
import { cargarProveedor } from "./proveedores/index.mjs";
import { obtenerSesion, sesionLlena } from "./sesiones.mjs";
import { ipDe, consumirMensajeIA, consumirReserva } from "./limites.mjs";
import * as whatsapp from "./whatsapp.mjs";
import { fechaLegible, horaLegible, aMinutos, ahora } from "./fechas.mjs";
import { log, enTurno, tel, recorte, seg, miles, tokensHoy } from "./registro.mjs";
import { inferirPropuesta, leerSi, leerDatos, datosConocidos } from "./confirmacion.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, "public");
const PORT = Number(process.env.PORT) || 3000;
const NOMBRE_IA = process.env.IA || "simulado";
const MAX_MENSAJES_MODELO = 20; // historial que se envía al modelo (controla costo)
const MAX_LARGO = 1000;         // caracteres por mensaje

const datos = JSON.parse(fs.readFileSync(path.join(here, "negocio.json"), "utf8"));
fs.mkdirSync(path.join(here, "data"), { recursive: true });
agenda.iniciarAgenda(datos, process.env.DB_RUTA || path.join(here, "data", "agenda.db"));
const proveedor = await cargarProveedor(NOMBRE_IA);

// ---------- Conversación (común a web y WhatsApp) ----------
const AVISO_SATURADO = "Estoy atendiendo muchas consultas en este momento 🙏. Intenta de nuevo en un minuto.";

// Cada mensaje es un "turno" con su número (#12) en todos los logs
function conversar(pedido) {
  return enTurno(async (turno) => {
    const { sesion, canal, telefono, mensaje } = pedido;
    const quien = canal === "whatsapp" ? `wa ${tel(telefono)}` : `web s:${sesion.id.slice(0, 4)}`;
    log("turno", `▶ ${quien} · mensaje ${Math.ceil(sesion.historial.length / 2) + 1} de la conversación · "${recorte(mensaje)}"`);
    try {
      const r = await conversarSinLog(pedido);
      const herramientas = turno.herramientas.length ? turno.herramientas.join(", ") : "ninguna";
      log("turno", `■ ${r.origen ?? "?"} · ${seg(Date.now() - turno.inicio)} · ${turno.llamadas} llamada(s) a la IA · ${miles(turno.tokens)} tok · herramientas: ${herramientas}` +
        `${r.citas?.length ? ` · citas: ${r.citas.map((c) => c.codigo).join(", ")}` : ""} · hoy ${tokensHoy()}`);
      log("turno", `  respuesta: "${recorte(r.respuesta, 140)}"`);
      return r;
    } catch (err) {
      log("turno", `■ ERROR tras ${seg(Date.now() - turno.inicio)}: ${err.stack ?? err.message}`);
      throw err;
    }
  });
}

async function conversarSinLog({ sesion, canal, telefono, mensaje, claveLimite }) {
  if (sesionLlena(sesion)) {
    log("turno", "conversación llena: se pide seguir por WhatsApp o Reservar");
    return { respuesta: "Hemos hablado bastante 😊. Para seguir, escríbenos por WhatsApp o usa el botón Reservar.", citas: [], origen: "sesion-llena" };
  }

  const bloqueo = consumirMensajeIA(claveLimite);
  if (bloqueo) return { respuesta: bloqueo, citas: [], origen: "limite" };

  const { ejecutar, citasNuevas, acciones } = crearEjecutor({ canal, telefono, codigos: sesion.codigos, sesion });

  // ¿Nico propuso una cita y esto es un "sí" claro? Se agenda sin la IA.
  const propuesta = sesion.propuesta;
  sesion.propuesta = null; // una propuesta vale solo para el mensaje siguiente
  if (propuesta) {
    const directo = await intentarAgendarDirecto({ sesion, canal, mensaje, propuesta, ejecutar });
    if (directo) {
      sesion.historial.push({ role: "user", content: mensaje }, { role: "assistant", content: directo.respuesta });
      return { respuesta: directo.respuesta, citas: citasNuevas.map(tarjeta), origen: directo.origen };
    }
  }

  sesion.historial.push({ role: "user", content: mensaje });
  let historial = sesion.historial.slice(-MAX_MENSAJES_MODELO);
  while (historial[0]?.role !== "user") historial = historial.slice(1);

  try {
    const respuesta = await proveedor.conversar({
      system: construirSystem(datos, canal), // se arma en cada mensaje: incluye la fecha y hora actuales
      historial,
      herramientas: definiciones(canal),
      ejecutar,
    });
    sesion.historial.push({ role: "assistant", content: respuesta });
    const texto = formatoRespuesta(respuesta);
    // Si Nico dejó planteada UNA cita ("¿Te la agendo?"), se recuerda para el próximo mensaje
    if (!citasNuevas.length) {
      sesion.propuesta = inferirPropuesta(texto, sesion.ultimaConsulta, datos.barberos, mensaje);
      if (sesion.propuesta) log("directo", `propuesta pendiente: ${describirPropuesta(sesion.propuesta)} (si responde con un sí claro, se agenda sin IA)`);
    }
    return { respuesta: texto, citas: citasNuevas.map(tarjeta), origen: "ia" };
  } catch (err) {
    // Si la agenda ya cambió (se agendó o canceló) y la IA falló DESPUÉS, no se
    // puede decir "intenta de nuevo": se confirma lo que sí se hizo.
    if (acciones.length) {
      log("turno", `⚠ la IA falló DESPUÉS de ${acciones.length} acción(es) en la agenda; el servidor las confirma sin IA (${err.message})`);
      const respuesta = [...acciones, datos.negocio.politicas.cancelacion].join("\n");
      sesion.historial.push({ role: "assistant", content: respuesta });
      return { respuesta, citas: citasNuevas.map(tarjeta), origen: "confirmacion" };
    }
    sesion.historial.pop(); // el mensaje sin respuesta no queda en el historial
    if (err.codigo === "SATURADO") {
      log("turno", `⚠ IA saturada: se responde "intenta en un minuto" y el mensaje no queda en el historial (${err.message})`);
      return { respuesta: AVISO_SATURADO, citas: [], origen: "saturado" };
    }
    throw err;
  }
}

// ---------- Agendar con un "sí" claro, sin IA (ver confirmacion.mjs) ----------
const describirPropuesta = (p) =>
  `${p.fecha} ${horaLegible(aMinutos(p.hora))} · ${agenda.servicio(p.servicio_id).nombre} · ${datos.barberos.find((b) => b.id === p.barbero_id)?.nombre ?? "cualquier barbero"}`;

// Devuelve { respuesta, origen } si resolvió sin IA, o null para que siga la IA.
async function intentarAgendarDirecto({ sesion, canal, mensaje, propuesta, ejecutar }) {
  const necesitaCelular = canal !== "whatsapp"; // en WhatsApp el número lo da Meta
  let nombre, celular;

  if (propuesta.falta) {
    // Se habían pedido nombre/celular (Nico o el servidor): ¿los dio?
    ({ nombre, celular } = leerDatos(mensaje));
    // Respondió solo "sí": cuenta como confirmación y se vuelven a pedir los datos
    if (!nombre && !celular && leerSi(mensaje).si) propuesta = { ...propuesta, falta: undefined };
  } else {
    const r = leerSi(mensaje);
    if (!r.si) {
      log("directo", `"${recorte(mensaje, 60)}" no es un sí claro → responde la IA`);
      return null;
    }
    ({ nombre, celular } = r);
  }
  // Lo que ya se sabía de la propuesta o de mensajes anteriores
  const conocidos = datosConocidos(sesion.historial);
  nombre ??= propuesta.nombre ?? conocidos.nombre;
  celular ??= propuesta.celular ?? conocidos.celular;

  const falta = [!nombre && "nombre", necesitaCelular && !celular && "celular"].filter(Boolean);
  if (falta.length) {
    if (propuesta.falta) {
      log("directo", `esperaba ${propuesta.falta.join(" y ")} y no lo reconocí en "${recorte(mensaje, 60)}" → responde la IA`);
      return null;
    }
    sesion.propuesta = { ...propuesta, nombre, celular, falta };
    log("directo", `sí claro, pero falta ${falta.join(" y ")} → lo pido (sin IA)`);
    const pide = falta.length === 2 ? "¿A nombre de quién la agendo y a qué celular?" : falta[0] === "nombre" ? "¿A nombre de quién la agendo?" : "¿A qué celular te la dejo?";
    return { respuesta: `¡Perfecto! ${pide}`, origen: "directo" };
  }

  log("directo", `sí claro → agendo sin IA: ${describirPropuesta(propuesta)} · ${nombre}`);
  const { fecha, hora, servicio_id, barbero_id } = propuesta;
  const r = await ejecutar("agendar_cita", { fecha, hora, servicio_id, barbero_id, nombre, telefono: celular ?? undefined });
  if (!r.ok) {
    log("directo", `no se pudo (${r.error}) → responde la IA`);
    return null;
  }
  const c = r.cita;
  return {
    origen: "directo",
    respuesta: `¡Listo, ${c.a_nombre_de.split(" ")[0]}! Quedó agendada tu cita ✂️\n` +
      `*${c.servicio}* con ${c.barbero}\n📅 ${c.cuando}\n💵 ${"$" + c.precio.toLocaleString("es-CO")}\n` +
      `Tu código es *${c.codigo}*. ${datos.negocio.politicas.cancelacion}`,
  };
}

// Red de seguridad de formato (el modelo de respaldo no siempre obedece):
//  - Markdown -> formato de WhatsApp (**negrita** -> *negrita*; sin encabezados)
//  - Horas al estilo colombiano: "13:45" o "13:00 p.m." -> "1:45 p. m.", "9:00 a.m." -> "9 a. m."
const HORA = /\b([01]?\d|2[0-3]):([0-5]\d)(?:\s*([ap])\.?\s?m\.?)?(?![\d:])/gi;
function formatoRespuesta(texto) {
  return texto
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/^#+\s*/gm, "")
    .replace(HORA, (original, h, m, sufijo) => {
      let hora = Number(h);
      if (sufijo && hora <= 12) { // ya traía a. m./p. m.: solo se normaliza
        if (sufijo.toLowerCase() === "p" && hora < 12) hora += 12;
        if (sufijo.toLowerCase() === "a" && hora === 12) hora = 0;
      }
      return horaLegible(hora * 60 + Number(m));
    });
}

// Datos de una cita para mostrarla en la web (sin teléfono)
const tarjeta = (c) => ({
  codigo: c.codigo, fecha: fechaLegible(c.fecha), hora: horaLegible(aMinutos(c.hora)),
  servicio: c.servicio, barbero: c.barbero, precio: c.precio, cliente: c.cliente,
});

// ---------- Web: chat ----------
async function chatWeb(body, ip) {
  const sesion = obtenerSesion(body?.sesion);
  const mensaje = typeof body?.mensaje === "string" ? body.mensaje.trim().slice(0, MAX_LARGO) : "";
  if (!mensaje) throw Object.assign(new Error("Mensaje vacío"), { status: 400 });
  if (sesion.ocupada) {
    log("web", `s:${sesion.id.slice(0, 4)} mandó otro mensaje antes de recibir respuesta; se rechaza ("${recorte(mensaje, 60)}")`);
    throw Object.assign(new Error("Espera la respuesta anterior"), { status: 429 });
  }
  sesion.ocupada = true;
  try {
    return { sesion: sesion.id, ...(await conversar({ sesion, canal: "web", mensaje, claveLimite: ip })) };
  } finally {
    sesion.ocupada = false;
  }
}

// ---------- WhatsApp ----------
// Los mensajes de un mismo número se atienden en orden (uno tras otro).
async function atenderWhatsApp({ id, telefono, tipo, texto }) {
  const sesion = obtenerSesion(`wa:${telefono}`, { fija: true });
  sesion.enCola = (sesion.enCola ?? 0) + 1;
  if (sesion.enCola > 1) log("wa", `${tel(telefono)} escribió mientras se atendía otro mensaje: queda en cola (${sesion.enCola - 1} antes)`);
  sesion.cola = (sesion.cola ?? Promise.resolve()).then(async () => {
    try {
      let respuesta;
      if (tipo !== "text" || !texto.trim()) {
        respuesta = "Por ahora solo leo mensajes de texto 🙏. ¿Me escribes lo que necesitas?";
      } else {
        ({ respuesta } = await conversar({ sesion, canal: "whatsapp", telefono, mensaje: texto.trim().slice(0, MAX_LARGO), claveLimite: `wa:${telefono}` }));
      }
      await whatsapp.enviarTexto(telefono, respuesta, id);
      return respuesta;
    } catch (err) {
      log("wa", `✖ error atendiendo ${tel(telefono)}: ${err.message}`);
      await whatsapp.enviarTexto(telefono, "Tuve un problema técnico 😥. Intenta de nuevo en un momento.").catch(() => {});
    } finally {
      sesion.enCola--;
    }
  });
  return sesion.cola;
}

// ---------- Utilidades HTTP ----------
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain" };

function enviarJSON(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

// Sirve archivos de public/ impidiendo salir de esa carpeta (../)
function servirEstatico(ruta, res) {
  // carpeta sin barra final (/sencilla) -> /sencilla/ (las rutas relativas de la página lo necesitan)
  if (!path.extname(ruta) && !ruta.endsWith("/")) {
    const carpeta = path.join(PUBLIC, decodeURIComponent(ruta));
    if (carpeta.startsWith(PUBLIC + path.sep) && fs.existsSync(carpeta) && fs.statSync(carpeta).isDirectory()) {
      res.writeHead(301, { Location: ruta + "/" }); return res.end();
    }
  }
  const archivo = path.join(PUBLIC, ruta.endsWith("/") ? decodeURIComponent(ruta) + "index.html" : decodeURIComponent(ruta));
  if (!archivo.startsWith(PUBLIC + path.sep) || !fs.existsSync(archivo) || !fs.statSync(archivo).isFile()) {
    return enviarJSON(res, 404, { error: "No encontrado" });
  }
  res.writeHead(200, { "Content-Type": `${TIPOS[path.extname(archivo)] || "application/octet-stream"}; charset=utf-8` });
  fs.createReadStream(archivo).pipe(res);
}

async function leerCuerpo(req, limite = 100_000) {
  const partes = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limite) throw Object.assign(new Error("Cuerpo muy grande"), { status: 413 });
    partes.push(chunk);
  }
  return Buffer.concat(partes);
}

function aJSON(buffer) {
  try { return JSON.parse(buffer.toString("utf8") || "{}"); }
  catch { throw Object.assign(new Error("JSON inválido"), { status: 400 }); }
}

// Errores de la agenda (horario ocupado, fecha inválida...) -> 400 con mensaje claro
function deAgenda(fn) {
  try { return fn(); }
  catch (err) { if (err.esDeAgenda) throw Object.assign(new Error(err.message), { status: 400 }); throw err; }
}

// ---------- Rutas ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const ruta = url.pathname;
  try {
    // --- WhatsApp ---
    if (ruta === "/webhook" && req.method === "GET") {
      const reto = whatsapp.verificar(url);
      res.writeHead(reto ? 200 : 403, { "Content-Type": "text/plain" });
      return res.end(reto ?? "Token de verificación incorrecto");
    }
    if (ruta === "/webhook" && req.method === "POST") {
      const crudo = await leerCuerpo(req);
      if (!whatsapp.firmaValida(crudo, req.headers["x-hub-signature-256"])) {
        log("wa", "✖ webhook rechazado: firma inválida");
        return enviarJSON(res, 401, { error: "Firma inválida" });
      }
      enviarJSON(res, 200, { ok: true }); // Meta exige respuesta rápida; se procesa después
      for (const m of whatsapp.extraerMensajes(aJSON(crudo))) atenderWhatsApp(m);
      return;
    }

    // --- Web ---
    if (ruta === "/api/negocio" && req.method === "GET") {
      return enviarJSON(res, 200, { ...datos, hoy: ahora().fecha, proveedor: NOMBRE_IA, whatsapp_activo: whatsapp.whatsappConfigurado() });
    }
    if (ruta === "/api/disponibilidad" && req.method === "GET") {
      const p = url.searchParams;
      const r = deAgenda(() => agenda.horasLibres(p.get("fecha"), p.get("servicio"), p.get("barbero") || undefined));
      log("formulario", `disponibilidad ${p.get("fecha")} · ${p.get("servicio")} · ${p.get("barbero") || "todos"} → ` +
        (r.abierto ? r.barberos.map((b) => `${b.nombre}: ${b.horas.length} horas`).join(" | ") : "cerrado"));
      return enviarJSON(res, 200, r);
    }
    if (ruta === "/api/reservar" && req.method === "POST") {
      const b = aJSON(await leerCuerpo(req, 5_000));
      log("formulario", `pide reservar ${b.fecha} ${b.hora} · ${b.servicio_id} · ${b.barbero_id || "cualquier barbero"} · ${tel(String(b.telefono ?? "").replace(/\D/g, ""))}`);
      const bloqueo = consumirReserva(ipDe(req));
      if (bloqueo) return enviarJSON(res, 429, { error: bloqueo });
      const cita = deAgenda(() => agenda.reservar({
        fecha: b.fecha, hora: b.hora, servicioId: b.servicio_id, barberoId: b.barbero_id || undefined,
        nombre: b.nombre, telefono: b.telefono, canal: "formulario",
      }));
      return enviarJSON(res, 200, { cita: tarjeta(cita) });
    }
    if (ruta === "/api/chat" && req.method === "POST") {
      return enviarJSON(res, 200, await chatWeb(aJSON(await leerCuerpo(req, 20_000)), ipDe(req)));
    }

    // --- Panel del barbero ---
    if (ruta === "/api/panel" && req.method === "GET") {
      if (!process.env.PANEL_CLAVE) return enviarJSON(res, 503, { error: "Panel desactivado: define PANEL_CLAVE" });
      if (req.headers["x-clave-panel"] !== process.env.PANEL_CLAVE) return enviarJSON(res, 401, { error: "Clave incorrecta" });
      const fecha = url.searchParams.get("fecha") || ahora().fecha;
      const citas = deAgenda(() => agenda.citasDelDia(fecha)).map((c) => ({
        ...c,
        telefono: c.canal === "local" ? "" : "···" + c.telefono.slice(-4), // el panel no necesita el número completo
      }));
      return enviarJSON(res, 200, { fecha, fecha_legible: fechaLegible(fecha), negocio: datos.negocio, barberos: datos.barberos, citas });
    }

    // --- Simulador de WhatsApp (solo pruebas locales) ---
    if (ruta === "/api/wa-simulado" && req.method === "POST") {
      if (process.env.WA_SIMULADOR !== "1") return enviarJSON(res, 404, { error: "No encontrado" });
      const b = aJSON(await leerCuerpo(req, 5_000));
      const telefono = agenda.normalizarTelefono(b.telefono);
      if (!telefono || typeof b.mensaje !== "string") return enviarJSON(res, 400, { error: "Faltan telefono o mensaje" });
      const respuesta = await atenderWhatsApp({ id: null, telefono, tipo: "text", texto: b.mensaje });
      return enviarJSON(res, 200, { respuesta });
    }

    if (req.method === "GET") return servirEstatico(ruta, res);
    enviarJSON(res, 404, { error: "No encontrado" });
  } catch (err) {
    if (err.status) {
      log("http", `${err.status} ${req.method} ${ruta}: ${err.message}`);
      return enviarJSON(res, err.status, { error: err.message });
    }
    log("error", `${req.method} ${ruta}: ${err.stack ?? err.message}`);
    if (!res.headersSent) enviarJSON(res, 500, { respuesta: "Tuve un problema técnico 😥. Intenta de nuevo o escríbenos por WhatsApp.", citas: [] });
  }
});

server.listen(PORT, () => {
  log("inicio", `Barbería demo en http://localhost:${PORT} · IA: ${NOMBRE_IA} · WhatsApp: ${whatsapp.whatsappConfigurado() ? "conectado" : "sin configurar"} · logs también en data/registro.log`);
});
