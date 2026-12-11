// =====================================================================
// agenda.mjs — La agenda de la barbería (SQLite incorporado en Node 22).
//
// Es la ÚNICA fuente de verdad sobre horarios: la web, WhatsApp y el
// panel del barbero leen y escriben aquí. La IA nunca decide si un
// horario está libre: pregunta a estas funciones, que validan todo
// (horario del local, días de cada barbero, choques, horas pasadas).
//
// Base de datos: archivo data/agenda.db (variable DB_RUTA; ":memory:"
// en pruebas). En Render (plan gratis) el disco se borra al redesplegar:
// suficiente para la demo; en producción iría PostgreSQL.
// =====================================================================
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import { ahora, sumarDias, diaSemana, esFechaValida, aMinutos, aHora, horaLegible } from "./fechas.mjs";
import { log, tel } from "./registro.mjs";

const PASO = 15;               // las citas empiezan cada 15 minutos
const ANTICIPACION_MIN = 30;   // no se agenda para dentro de menos de 30 min
const DIAS_MAXIMOS = 30;       // se agenda hasta 30 días adelante
const MAX_CITAS_POR_CLIENTE = 3; // citas futuras activas por teléfono (anti-abuso)

let db, negocio, servicios, barberos;

export function iniciarAgenda(datosNegocio, ruta = process.env.DB_RUTA || "data/agenda.db") {
  negocio = datosNegocio.negocio;
  servicios = new Map(datosNegocio.servicios.map((s) => [s.id, s]));
  barberos = datosNegocio.barberos;
  db = new DatabaseSync(ruta);
  db.exec(`
    CREATE TABLE IF NOT EXISTS citas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo TEXT UNIQUE NOT NULL,
      fecha TEXT NOT NULL,            -- AAAA-MM-DD (hora de Colombia)
      inicio INTEGER NOT NULL,        -- minutos desde medianoche
      fin INTEGER NOT NULL,
      barbero_id TEXT NOT NULL,
      servicio_id TEXT NOT NULL,
      cliente_nombre TEXT NOT NULL,
      cliente_tel TEXT NOT NULL,
      canal TEXT NOT NULL,            -- web | formulario | whatsapp | local
      estado TEXT NOT NULL DEFAULT 'confirmada',  -- confirmada | cancelada
      creada TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS citas_dia ON citas (fecha, barbero_id);
    CREATE TABLE IF NOT EXISTS dias_sembrados (fecha TEXT PRIMARY KEY);
  `);
}

// ---------- Errores con mensaje para la clienta / la IA ----------
const falla = (mensaje) => Object.assign(new Error(mensaje), { esDeAgenda: true });

// ---------- Utilidades ----------
// "300 123 4567", "+57 300...", "57300..." -> "573001234567"
export function normalizarTelefono(tel) {
  const d = String(tel ?? "").replace(/\D/g, "");
  if (/^3\d{9}$/.test(d)) return "57" + d;
  if (/^573\d{9}$/.test(d)) return d;
  if (/^\d{10,15}$/.test(d)) return d; // otros países
  return null;
}

function nuevoCodigo() {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I
  for (;;) {
    const c = "FILO-" + Array.from(crypto.randomBytes(4), (b) => letras[b % letras.length]).join("");
    if (!db.prepare("SELECT 1 FROM citas WHERE codigo = ?").get(c)) return c;
  }
}

export function servicio(id) {
  const s = servicios.get(id);
  if (!s) throw falla(`No existe el servicio "${id}". Servicios: ${[...servicios.keys()].join(", ")}`);
  return s;
}

function horarioDe(fecha) {
  const h = negocio.horario[diaSemana(fecha)];
  return h ? [aMinutos(h[0]), aMinutos(h[1])] : null;
}

function validarFecha(fecha) {
  if (!esFechaValida(fecha)) throw falla(`Fecha inválida "${fecha}". Usa el formato AAAA-MM-DD.`);
  const hoy = ahora().fecha;
  if (fecha < hoy) throw falla("Esa fecha ya pasó.");
  if (fecha > sumarDias(hoy, DIAS_MAXIMOS)) throw falla(`Solo se agenda hasta ${DIAS_MAXIMOS} días adelante.`);
}

const ocupadas = (fecha, barberoId) =>
  db.prepare("SELECT inicio, fin FROM citas WHERE fecha = ? AND barbero_id = ? AND estado = 'confirmada'").all(fecha, barberoId);

const chocan = (inicio, fin, citas) => citas.some((c) => inicio < c.fin && c.inicio < fin);

// ---------- Consultas ----------
// Horas libres de un día para un servicio, por barbero.
export function horasLibres(fecha, servicioId, barberoId) {
  validarFecha(fecha);
  const s = servicio(servicioId);
  sembrarSiFalta(fecha);
  const horario = horarioDe(fecha);
  if (!horario) return { fecha, abierto: false, barberos: [] };

  const { fecha: hoy, minutos: ya } = ahora();
  const desde = fecha === hoy ? Math.ceil((ya + ANTICIPACION_MIN) / PASO) * PASO : horario[0];
  const lista = barberos.filter((b) => b.dias.includes(diaSemana(fecha)) && (!barberoId || b.id === barberoId));
  if (barberoId && !barberos.some((b) => b.id === barberoId)) throw falla(`No existe el barbero "${barberoId}".`);

  return {
    fecha,
    abierto: true,
    barberos: lista.map((b) => {
      const citas = ocupadas(fecha, b.id);
      const horas = [];
      for (let t = Math.max(desde, horario[0]); t + s.duracion <= horario[1]; t += PASO) {
        if (!chocan(t, t + s.duracion, citas)) horas.push(aHora(t));
      }
      return { id: b.id, nombre: b.nombre, horas };
    }),
  };
}

// ---------- Reservar ----------
// Envoltura con logs: toda reserva (web, formulario, WhatsApp) queda registrada,
// también las rechazadas con el motivo.
export function reservar(pedido) {
  const { fecha, hora, servicioId, barberoId, telefono, canal } = pedido;
  const que = `${fecha} ${hora} · ${servicioId} · ${barberoId || "cualquier barbero"} · ${canal} · ${tel(normalizarTelefono(telefono) ?? telefono)}`;
  try {
    const c = reservarSinLog(pedido);
    log("agenda", `✔ reservada ${c.codigo} · ${c.fecha} ${horaLegible(aMinutos(c.hora))}–${horaLegible(aMinutos(c.hora_fin))} · ${c.servicio} · ${c.barbero} · ${canal} · ${tel(c.telefono)}`);
    return c;
  } catch (err) {
    log("agenda", `✖ reserva rechazada: ${err.message} | pedido: ${que}`);
    throw err;
  }
}

function reservarSinLog({ fecha, hora, servicioId, barberoId, nombre, telefono, canal }) {
  validarFecha(fecha);
  const s = servicio(servicioId);
  const inicio = aMinutos(hora);
  if (inicio === null || inicio % PASO) throw falla(`Hora inválida "${hora}". Usa una hora de ver_disponibilidad (ej. "3:30 p. m."), en bloques de ${PASO} minutos.`);
  const tel = normalizarTelefono(telefono);
  if (!tel) throw falla("Necesito un número de celular válido (10 dígitos).");
  const nombreLimpio = String(nombre ?? "").replace(/[^\p{L}\p{M} .'-]/gu, "").trim().slice(0, 60);
  if (nombreLimpio.length < 2) throw falla("Necesito el nombre de la persona para la cita.");

  // BEGIN IMMEDIATE: bloquea la base mientras se verifica y se guarda,
  // así dos personas no pueden tomar el mismo horario a la vez.
  db.exec("BEGIN IMMEDIATE");
  try {
    const libres = horasLibres(fecha, servicioId, barberoId);
    if (!libres.abierto) throw falla("Ese día estamos cerrados.");
    const barbero = libres.barberos.find((b) => b.horas.includes(aHora(inicio)));
    if (!barbero) {
      throw falla(barberoId
        ? "Ese horario ya no está disponible con ese barbero. Consulta la disponibilidad de nuevo."
        : "Ese horario ya no está disponible. Consulta la disponibilidad de nuevo.");
    }
    const { fecha: hoy, minutos: ya } = ahora();
    const futuras = db.prepare("SELECT fecha, inicio, fin FROM citas WHERE cliente_tel = ? AND estado = 'confirmada' AND (fecha > ? OR (fecha = ? AND fin > ?))").all(tel, hoy, hoy, ya);
    if (futuras.length >= MAX_CITAS_POR_CLIENTE) throw falla(`Ese número ya tiene ${MAX_CITAS_POR_CLIENTE} citas pendientes. Cancela alguna para agendar otra.`);
    if (futuras.some((c) => c.fecha === fecha && inicio < c.fin && c.inicio < inicio + s.duracion)) throw falla("Ese número ya tiene otra cita a esa misma hora.");

    const codigo = nuevoCodigo();
    db.prepare(`INSERT INTO citas (codigo, fecha, inicio, fin, barbero_id, servicio_id, cliente_nombre, cliente_tel, canal)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(codigo, fecha, inicio, inicio + s.duracion, barbero.id, s.id, nombreLimpio, tel, canal);
    db.exec("COMMIT");
    return describir(db.prepare("SELECT * FROM citas WHERE codigo = ?").get(codigo));
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// ---------- Citas de un cliente / cancelar ----------
export function citasPendientes(telefono) {
  const tel = normalizarTelefono(telefono);
  if (!tel) return [];
  const { fecha: hoy, minutos: ya } = ahora();
  return db.prepare("SELECT * FROM citas WHERE cliente_tel = ? AND estado = 'confirmada' AND (fecha > ? OR (fecha = ? AND inicio > ?)) ORDER BY fecha, inicio")
    .all(tel, hoy, hoy, ya).map(describir);
}

export function citaPorCodigo(codigo) {
  const c = db.prepare("SELECT * FROM citas WHERE codigo = ?").get(String(codigo ?? "").trim().toUpperCase());
  return c ? describir(c) : null;
}

// Solo cancela si el teléfono coincide con el de la cita (nadie cancela citas ajenas)
export function cancelar(codigo, telefono) {
  const c = db.prepare("SELECT * FROM citas WHERE codigo = ?").get(String(codigo ?? "").trim().toUpperCase());
  const rechazar = (motivo, detalle) => {
    log("agenda", `✖ cancelación rechazada ${codigo} (${tel(normalizarTelefono(telefono) ?? telefono)}): ${detalle ?? motivo}`);
    return falla(motivo);
  };
  if (!c) throw rechazar("No encontré una cita con ese código para este número.", "el código no existe");
  if (c.cliente_tel !== normalizarTelefono(telefono)) throw rechazar("No encontré una cita con ese código para este número.", `el teléfono no coincide (la cita es de ${tel(c.cliente_tel)})`);
  if (c.estado === "cancelada") throw rechazar("Esa cita ya estaba cancelada.");
  const { fecha: hoy, minutos: ya } = ahora();
  if (c.fecha < hoy || (c.fecha === hoy && c.inicio <= ya)) throw rechazar("Esa cita ya pasó.");
  db.prepare("UPDATE citas SET estado = 'cancelada' WHERE id = ?").run(c.id);
  const d = describir({ ...c, estado: "cancelada" });
  log("agenda", `✔ cancelada ${d.codigo} · ${d.fecha} ${horaLegible(c.inicio)} · ${d.servicio} · ${d.barbero} · ${tel(c.cliente_tel)}`);
  return d;
}

// ---------- Panel del barbero ----------
export function citasDelDia(fecha) {
  if (!esFechaValida(fecha)) throw falla("Fecha inválida.");
  if (fecha >= ahora().fecha) sembrarSiFalta(fecha); // días pasados no se rellenan
  return db.prepare("SELECT * FROM citas WHERE fecha = ? AND estado = 'confirmada' ORDER BY inicio").all(fecha).map(describir);
}

function describir(c) {
  const s = servicios.get(c.servicio_id);
  return {
    codigo: c.codigo,
    fecha: c.fecha,
    hora: aHora(c.inicio),
    hora_fin: aHora(c.fin),
    servicio_id: c.servicio_id,
    servicio: s?.nombre ?? c.servicio_id,
    precio: s?.precio ?? null,
    barbero_id: c.barbero_id,
    barbero: barberos.find((b) => b.id === c.barbero_id)?.nombre ?? c.barbero_id,
    cliente: c.cliente_nombre,
    telefono: c.cliente_tel,
    canal: c.canal,
    estado: c.estado,
  };
}

// ---------- Datos de demostración ----------
// Para que la agenda no se vea vacía, cada día se llena con algunas citas
// ficticias "del local" la primera vez que se consulta. Se desactiva con
// SEMILLA_DEMO=0. Es determinista: el mismo día siempre queda igual.
const NOMBRES = ["Santiago", "Sebastián", "Juan José", "Samuel", "Matías", "Alejandro", "Daniel", "Felipe", "Esteban", "Tomás", "David", "Nicolás"];

function sembrarSiFalta(fecha) {
  if (process.env.SEMILLA_DEMO === "0") return;
  if (db.prepare("SELECT 1 FROM dias_sembrados WHERE fecha = ?").get(fecha)) return;
  db.prepare("INSERT INTO dias_sembrados (fecha) VALUES (?)").run(fecha);
  const horario = horarioDe(fecha);
  if (!horario) return;

  let semilla = [...fecha].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  const azar = () => ((semilla = (semilla * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const lista = [...servicios.values()];
  for (const b of barberos.filter((x) => x.dias.includes(diaSemana(fecha)))) {
    for (let t = horario[0]; t < horario[1]; t += PASO * 2) {
      if (azar() > 0.3) continue; // ~30 % de los espacios ocupados
      const s = lista[Math.floor(azar() * lista.length)];
      if (t + s.duracion > horario[1] || chocan(t, t + s.duracion, ocupadas(fecha, b.id))) continue;
      const nombre = NOMBRES[Math.floor(azar() * NOMBRES.length)];
      db.prepare(`INSERT INTO citas (codigo, fecha, inicio, fin, barbero_id, servicio_id, cliente_nombre, cliente_tel, canal)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'local')`).run(nuevoCodigo(), fecha, t, t + s.duracion, b.id, s.id, nombre, "570000000000");
    }
  }
}
