// =====================================================================
// app.js — Página de la barbería: servicios, barberos, chat con Nico (IA)
// y reserva por pasos (sin IA). Ambos usan la MISMA agenda del servidor.
// Seguridad: el texto que llega del servidor se pinta con textContent
// (nunca innerHTML), así un mensaje no puede inyectar código en la página.
// =====================================================================
const $ = (s) => document.querySelector(s);
const pesos = (n) => "$" + n.toLocaleString("es-CO");
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

let datos = null; // negocio, servicios, barberos (de /api/negocio)

// Crea un elemento: el("div", { class: "x" }, "texto", hijo...)
function el(etiqueta, attrs = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const h of hijos.flat()) if (h != null) e.append(h);
  return e;
}

// "*negrita*" -> <b> sin usar innerHTML
function conNegritas(texto) {
  return texto.split(/(\*[^*\n]+\*)/g).map((t) => (/^\*[^*\n]+\*$/.test(t) ? el("b", {}, t.slice(1, -1)) : t));
}

function toast(texto) {
  const t = $("#toast");
  t.textContent = texto;
  t.classList.add("visible");
  clearTimeout(toast.temporizador);
  toast.temporizador = setTimeout(() => t.classList.remove("visible"), 2600);
}

// ---------- Fechas (hora de Colombia, calculada en el servidor) ----------
function sumarDias(fecha, n) {
  const d = new Date(fecha + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const diaDe = (fecha) => DIAS[new Date(fecha + "T00:00:00Z").getUTCDay()];
function hora12(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "a. m." : "p. m."}`;
}

// ---------- Página ----------
function pintarPagina() {
  const { negocio, servicios, barberos } = datos;
  $("#eslogan").textContent = negocio.eslogan;
  $("#desde-precio").textContent = pesos(Math.min(...servicios.map((s) => s.precio)));

  $("#lista-servicios").replaceChildren(...servicios.map((s) =>
    el("article", { class: "servicio" },
      el("div", { class: "fila" }, el("h3", {}, s.nombre), el("span", { class: "precio" }, pesos(s.precio))),
      el("span", { class: "duracion" }, `⏱ ${s.duracion} min`),
      el("p", {}, s.descripcion),
      el("button", { class: "btn", onclick: () => abrirReserva({ servicio: s.id }) }, "Reservar"))));

  const iniciales = ["L", "M", "M", "J", "V", "S", "D"];
  const orden = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
  $("#lista-barberos").replaceChildren(...barberos.map((b) =>
    el("article", { class: "barbero" },
      el("div", { class: "cara" }, b.nombre[0]),
      el("div", {},
        el("h3", {}, b.nombre),
        el("p", { class: "esp" }, b.especialidad),
        el("div", { class: "dias", "aria-label": "Días que trabaja: " + b.dias.join(", ") },
          orden.map((d, i) => el("span", { class: b.dias.includes(d) ? "si" : "", title: d }, iniciales[i])))),
      el("button", { class: "btn borde", onclick: () => abrirReserva({ barbero: b.id }) }, `Agendar con ${b.nombre}`))));

  $("#direccion").textContent = "📍 " + negocio.direccion;
  $("#pagos").textContent = "💳 " + negocio.pagos;
  $("#politicas").replaceChildren(...Object.values(negocio.politicas).map((p) => el("li", {}, p)));
  const hoy = diaDe(datos.hoy);
  $("#horario").replaceChildren(...orden.map((d) => {
    const h = negocio.horario[d];
    return el("tr", { class: d === hoy ? "hoy" : "" },
      el("td", {}, d + (d === hoy ? " (hoy)" : "")),
      el("td", { class: h ? "" : "cerrado" }, h ? `${hora12(h[0])} – ${hora12(h[1])}` : "Cerrado"));
  }));
}

// ---------- Chat con Nico ----------
const chat = { sesion: sessionStorage.getItem("sesionNico"), ocupado: false, iniciado: false };
const RAPIDAS = ["Quiero un corte mañana en la tarde", "¿Cuánto cuesta el fade?", "¿Qué días trabaja Camilo?", "Quiero cancelar una cita"];

function abrirChat() {
  $("#chat").classList.add("abierto");
  if (!chat.iniciado) {
    chat.iniciado = true;
    agregarMensaje("bot", "¡Hola! Soy Nico 💈. Te ayudo a agendar tu cita o resolver dudas. ¿Qué te quieres hacer y para cuándo?");
    $("#rapidas").replaceChildren(...RAPIDAS.map((r) => el("button", { onclick: () => enviar(r) }, r)));
    if (datos?.proveedor === "simulado") $("#chat-estado").textContent = "Modo demo sin IA";
  }
  $("#entrada").focus();
}

function agregarMensaje(quien, texto) {
  const m = el("div", { class: `msg ${quien}` }, quien === "bot" ? conNegritas(texto) : texto);
  $("#mensajes").append(m);
  $("#mensajes").scrollTop = $("#mensajes").scrollHeight;
  return m;
}

function tarjetaCita(c) {
  return el("div", { class: "cita" },
    el("div", { class: "ok" }, "✓ Cita confirmada"),
    el("div", { class: "codigo" }, c.codigo),
    el("dl", {},
      el("dt", {}, "Cuándo"), el("dd", {}, `${c.fecha}, ${c.hora}`),
      el("dt", {}, "Servicio"), el("dd", {}, `${c.servicio} · ${pesos(c.precio)}`),
      el("dt", {}, "Barbero"), el("dd", {}, c.barbero),
      el("dt", {}, "A nombre de"), el("dd", {}, c.cliente)));
}

async function enviar(texto) {
  texto = texto.trim();
  if (!texto || chat.ocupado) return;
  chat.ocupado = true;
  $("#rapidas").replaceChildren();
  agregarMensaje("yo", texto);
  const escribiendo = el("div", { class: "msg bot escribiendo" }, el("i"), el("i"), el("i"));
  $("#mensajes").append(escribiendo);
  $("#mensajes").scrollTop = $("#mensajes").scrollHeight;
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sesion: chat.sesion, mensaje: texto }) });
    const j = await r.json();
    escribiendo.remove();
    if (j.sesion) { chat.sesion = j.sesion; sessionStorage.setItem("sesionNico", j.sesion); }
    agregarMensaje("bot", j.respuesta ?? j.error ?? "Algo salió mal. Intenta de nuevo.");
    for (const c of j.citas ?? []) { $("#mensajes").append(tarjetaCita(c)); toast("Cita agendada ✓"); }
    $("#mensajes").scrollTop = $("#mensajes").scrollHeight;
  } catch {
    escribiendo.remove();
    agregarMensaje("bot", "No me pude conectar 😥. Revisa tu internet e intenta de nuevo.");
  } finally {
    chat.ocupado = false;
  }
}

$("#abrir-chat").addEventListener("click", () => ($("#chat").classList.contains("abierto") ? $("#chat").classList.remove("abierto") : abrirChat()));
$("#abrir-chat-hero").addEventListener("click", abrirChat);
$("#cerrar-chat").addEventListener("click", () => $("#chat").classList.remove("abierto"));
$("#form-chat").addEventListener("submit", (e) => { e.preventDefault(); const t = $("#entrada").value; $("#entrada").value = ""; enviar(t); });

// ---------- Reserva por pasos (sin IA) ----------
const reserva = { paso: 0, servicio: null, barbero: null, fecha: null, hora: null, barberoAsignado: null };
const PASOS = ["servicio", "barbero", "horario", "datos"];

function abrirReserva(inicio = {}) {
  Object.assign(reserva, { paso: 0, servicio: null, barbero: null, fecha: null, hora: null, barberoAsignado: null }, inicio);
  reserva.barberoElegido = Boolean(inicio.barbero); // vino de "Agendar con X": no se vuelve a preguntar
  if (reserva.servicio) reserva.paso = 1;
  $("#reserva").hidden = false;
  $("#velo").classList.add("visible");
  pintarPaso();
}
function cerrarReserva() {
  $("#reserva").hidden = true;
  $("#velo").classList.remove("visible");
}
const ir = (paso) => { reserva.paso = paso; pintarPaso(); };

function pintarPaso() {
  [...$("#pasos").children].forEach((li, i) => { li.className = i === reserva.paso ? "activo" : i < reserva.paso ? "hecho" : ""; });
  $("#atras").style.visibility = reserva.paso > 0 && reserva.paso < 4 ? "visible" : "hidden";
  const s = datos.servicios.find((x) => x.id === reserva.servicio);
  const b = datos.barberos.find((x) => x.id === reserva.barbero);
  $("#resumen").textContent = [s && `${s.nombre} · ${pesos(s.precio)}`, reserva.paso > 1 && (b ? b.nombre : "Cualquier barbero"), reserva.fecha && reserva.hora && `${diaDe(reserva.fecha)} ${hora12(reserva.hora)}`].filter(Boolean).join("  ·  ");
  ({ 0: pasoServicio, 1: pasoBarbero, 2: pasoHorario, 3: pasoDatos }[reserva.paso] ?? (() => {}))();
}

function pasoServicio() {
  $("#reserva-cuerpo").replaceChildren(el("h3", {}, "¿Qué te vas a hacer?"),
    el("div", { class: "opciones" }, datos.servicios.map((s) =>
      el("button", { class: "opcion", onclick: () => { reserva.servicio = s.id; ir(reserva.barberoElegido ? 2 : 1); } },
        el("span", { class: "derecha" }, pesos(s.precio)), s.nombre, el("small", {}, `${s.duracion} min`)))));
}

function pasoBarbero() {
  const opcion = (id, nombre, detalle) => el("button", { class: "opcion", onclick: () => { reserva.barbero = id; ir(2); } }, nombre, el("small", {}, detalle));
  $("#reserva-cuerpo").replaceChildren(el("h3", {}, "¿Con quién?"),
    el("div", { class: "opciones" },
      opcion(null, "Cualquier barbero", "El primero que tenga espacio"),
      datos.barberos.map((b) => opcion(b.id, b.nombre, b.especialidad))));
}

function pasoHorario() {
  const barbero = datos.barberos.find((b) => b.id === reserva.barbero);
  const dias = Array.from({ length: 14 }, (_, i) => sumarDias(datos.hoy, i));
  const atiende = (f) => Boolean(datos.negocio.horario[diaDe(f)]) && (!barbero || barbero.dias.includes(diaDe(f)));
  if (!reserva.fecha || !atiende(reserva.fecha)) reserva.fecha = dias.find(atiende);
  const lista = el("div", { class: "dias-lista" }, dias.map((f) => {
    const nombre = diaDe(f);
    const abre = atiende(f);
    const d = new Date(f + "T00:00:00Z");
    return el("button", { class: "dia" + (f === reserva.fecha ? " activo" : ""), disabled: !abre, onclick: () => { reserva.fecha = f; pasoHorario(); } },
      f === datos.hoy ? "hoy" : nombre.slice(0, 3), el("b", {}, d.getUTCDate()), MESES[d.getUTCMonth()]);
  }));
  const horas = el("div", {}, el("p", { class: "vacio" }, "Buscando horas libres…"));
  $("#reserva-cuerpo").replaceChildren(el("h3", {}, "Elige día y hora"), lista, horas);
  lista.querySelector(".activo")?.scrollIntoView({ inline: "center", block: "nearest" });
  cargarHoras(horas);
}

async function cargarHoras(contenedor) {
  const q = new URLSearchParams({ fecha: reserva.fecha, servicio: reserva.servicio, ...(reserva.barbero && { barbero: reserva.barbero }) });
  const r = await (await fetch("/api/disponibilidad?" + q)).json();
  if (r.error) return contenedor.replaceChildren(el("p", { class: "vacio" }, r.error));
  if (!r.abierto) return contenedor.replaceChildren(el("p", { class: "vacio" }, "Ese día no abrimos."));

  // Hora -> primer barbero libre (si eligió "cualquiera" se muestra una sola lista)
  const grupos = reserva.barbero ? r.barberos : [{ nombre: "Cualquier barbero", horas: [...new Set(r.barberos.flatMap((b) => b.horas))].sort() }];
  const quien = (h) => reserva.barbero ?? r.barberos.find((b) => b.horas.includes(h))?.id;
  const franjas = [["Mañana", (h) => h < "12:00"], ["Tarde", (h) => h >= "12:00" && h < "17:00"], ["Noche", (h) => h >= "17:00"]];

  const bloques = grupos.flatMap((g) => franjas.map(([nombre, en]) => {
    const hs = g.horas.filter(en);
    return hs.length ? el("div", { class: "grupo-horas" }, el("h4", {}, nombre),
      el("div", { class: "horas" }, hs.map((h) => el("button", { class: "hora", onclick: () => { reserva.hora = h; reserva.barberoAsignado = quien(h); ir(3); } }, hora12(h))))) : null;
  })).filter(Boolean);
  contenedor.replaceChildren(...(bloques.length ? bloques : [el("p", { class: "vacio" }, "No quedan horas libres ese día. Prueba otro 🙏")]));
}

function pasoDatos() {
  const nombre = el("input", { id: "r-nombre", autocomplete: "name", maxlength: 60, placeholder: "Ej: Carlos Pérez" });
  const tel = el("input", { id: "r-tel", type: "tel", autocomplete: "tel", inputmode: "numeric", maxlength: 16, placeholder: "300 123 4567" });
  const error = el("p", { class: "error" });
  const boton = el("button", { class: "btn grande", type: "submit" }, "Confirmar cita");
  const form = el("form", { class: "campos", onsubmit: async (e) => {
    e.preventDefault();
    boton.disabled = true; error.textContent = "";
    try {
      const r = await fetch("/api/reservar", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fecha: reserva.fecha, hora: reserva.hora, servicio_id: reserva.servicio, barbero_id: reserva.barberoAsignado, nombre: nombre.value, telefono: tel.value }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      reserva.paso = 4;
      [...$("#pasos").children].forEach((li) => (li.className = "hecho"));
      $("#atras").style.visibility = "hidden";
      $("#reserva-cuerpo").replaceChildren(tarjetaCita(j.cita),
        el("p", { class: "vacio" }, "Guarda tu código: lo necesitas para cancelar o cambiar la cita (también con Nico)."),
        el("button", { class: "btn", onclick: cerrarReserva }, "Listo"));
      toast("Cita agendada ✓");
    } catch (err) {
      error.textContent = err.message || "No se pudo agendar. Intenta de nuevo.";
      boton.disabled = false;
    }
  } },
    el("h3", {}, "¿A nombre de quién?"),
    el("label", {}, "Nombre", nombre),
    el("label", {}, "Celular (para recordarte la cita)", tel),
    error, boton);
  $("#reserva-cuerpo").replaceChildren(form);
  nombre.focus();
}

document.querySelectorAll("[data-reservar]").forEach((b) => b.addEventListener("click", () => abrirReserva()));
$("#cerrar-reserva").addEventListener("click", cerrarReserva);
$("#velo").addEventListener("click", cerrarReserva);
$("#atras").addEventListener("click", () => ir(reserva.paso === 2 && reserva.barberoElegido ? 0 : Math.max(0, reserva.paso - 1)));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarReserva(); });

// ---------- Inicio ----------
(async () => {
  datos = await (await fetch("/api/negocio")).json();
  pintarPagina();
})();
