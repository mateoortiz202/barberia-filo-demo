// =====================================================================
// confirmacion.mjs — Agendar con un "sí" claro SIN depender de la IA.
//
// Problema: a veces el modelo (sobre todo el de respaldo) pregunta
// "¿Te la agendo?", la persona dice "sí, dale" y el modelo vuelve a
// preguntar en vez de agendar. Gasta cuota y frustra.
//
// Solución, en dos partes:
//  1. inferirPropuesta(): cuando Nico pregunta "¿Te la agendo?" con UNA
//     sola hora concreta, el servidor arma la propuesta (día, hora,
//     servicio, barbero) a partir de la última consulta de disponibilidad.
//  2. leerSi() / leerDatos(): si la persona responde con un sí claro
//     ("sí", "dale", "de una", "sí, soy Mateo"), el servidor agenda
//     directamente. Si hay cualquier duda ("sí pero a las 2", "no",
//     "mejor el viernes"), el mensaje sigue a la IA como siempre.
//
// Funciones puras (sin agenda ni red) para poder probarlas.
// =====================================================================
import { aMinutos, aHora } from "./fechas.mjs";

// Minúsculas y sin tildes ("Sí, agéndala" -> "si, agendala")
const plano = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Palabras que por sí solas significan "sí"
const AFIRMA = new Set([
  "si", "sii", "siii", "sip", "dale", "listo", "ok", "okay", "oka", "okey", "claro", "perfecto", "confirmo",
  "confirmado", "confirmada", "agendala", "agendamela", "agendame", "agendalo", "reservala", "separala",
  "hagale", "hagamosle", "va", "vale", "correcto", "exacto", "bueno", "genial", "super", "obvio", "porsupuesto",
]);
// Relleno que puede acompañar al sí sin cambiar su sentido
const RELLENO = new Set([
  "de", "una", "por", "favor", "porfa", "porfi", "porfavor", "gracias", "muchas", "mil", "pues", "entonces",
  "esa", "ese", "eso", "esta", "asi", "esta", "bien", "me", "la", "lo", "el", "y", "a", "mi", "es", "nombre",
  "soy", "llamo", "cel", "celular", "numero", "telefono", "whatsapp", "hermano", "parce", "mano", "bro",
  "amigo", "nico", "todo", "perfecta", "sirve", "queda", "supuesto", "hagamos", "andale", "venga", "sisas", "seria", "ya", "quedo",
]);
// Palabras que cortan la captura de un nombre ("soy Mateo y mi cel es...")
const FIN_NOMBRE = new Set(["y", "mi", "cel", "celular", "numero", "telefono", "por", "porfa", "porfavor", "gracias", "con", "para", "de", "el", "la"]);

const NO_ES_NOMBRE = new Set([
  "nuevo", "nueva", "cliente", "yo", "el", "la", "de", "del", "muy", "bien", "mayor", "menor", "estudiante",
  "nino", "nina", "un", "una", "medio", "calvo", "barbero", "papa", "mama", "amigo", "amiga", "colombiano",
]);

// Celular colombiano dentro de un texto ("300 123 4567", "+57 300-123-4567")
const CELULAR = /(?:\+?57[\s-]?)?3\d{2}[\s-]?\d{3}[\s-]?\d{4}/;

// Nombre dicho con una frase típica: "soy X", "me llamo X", "a nombre de X", "mi nombre es X"
export function extraerNombre(texto) {
  const m = /(?:a nombre de|me llamo|mi nombre es|\bsoy)\s+(.+)/iu.exec(String(texto ?? ""));
  if (!m) return null;
  // "soy nuevo", "soy de Laureles", "soy cliente": no son nombres
  if (NO_ES_NOMBRE.has(plano(m[1].split(/[\s,.;:!¡?¿]+/)[0]))) return null;
  const palabras = [];
  for (const p of m[1].split(/[\s,.;:!¡?¿]+/)) {
    if (!p) continue;
    if (!/^[\p{L}'-]+$/u.test(p) || FIN_NOMBRE.has(plano(p))) break;
    palabras.push(p);
    if (palabras.length === 3) break;
  }
  const nombre = palabras.join(" ");
  return nombre.length >= 2 ? capitalizar(nombre) : null;
}

const capitalizar = (n) => n.split(" ").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");

export function extraerCelular(texto) {
  const m = CELULAR.exec(String(texto ?? ""));
  return m ? m[0].replace(/\D/g, "").slice(-10) : null;
}

// ¿Es un sí claro? Devuelve { si, nombre?, celular? }.
// Es estricto a propósito: ante la duda, que responda la IA.
export function leerSi(texto) {
  const original = String(texto ?? "").trim();
  if (!original || original.length > 120) return { si: false };
  const nombre = extraerNombre(original);
  const celular = extraerCelular(original);

  // Se quitan el nombre y el celular; lo que queda debe ser solo "sí" y relleno
  let resto = original;
  if (nombre) resto = resto.replace(new RegExp(nombre.split(" ").map(escapar).join("\\s+"), "iu"), " ");
  const cel = CELULAR.exec(resto);
  if (cel) resto = resto.replace(cel[0], " ");

  const palabras = resto.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let afirma = false;
  const desconocidas = [];
  for (const p of palabras) {
    const q = plano(p);
    if (AFIRMA.has(q)) afirma = true;
    else if (!RELLENO.has(q)) desconocidas.push(p);
  }
  // Frases de varias palabras que también son un sí
  if (/\b(de una|de unaa|por supuesto|me sirve|esa me sirve|me queda bien)\b/.test(plano(resto))) afirma = true;
  if (!afirma) return { si: false };
  // "Sí, Carlos" (sin "soy"): 1 a 3 palabras con mayúscula se toman como nombre
  if (desconocidas.length && !nombre && desconocidas.length <= 3 && desconocidas.every((p) => /^\p{Lu}\p{Ll}+$/u.test(p))) {
    return { si: true, nombre: desconocidas.join(" "), celular };
  }
  if (desconocidas.length) return { si: false };
  return { si: true, nombre, celular };
}

// Respuesta cuando el servidor pidió un dato ("¿A nombre de quién?").
// Acepta "Mateo", "Mateo Ortiz", "soy Mateo, 300 123 4567"...
const NIEGA = /\b(no|mejor|cambi|otra|otro|cancel|espera|despues|luego|hora|dia|manana|tarde|noche)/;
export function leerDatos(texto) {
  const original = String(texto ?? "").trim();
  if (!original || original.length > 120) return {};
  const celular = extraerCelular(original);
  let nombre = extraerNombre(original);
  if (!nombre) {
    // Todo el mensaje (sin el celular) parece un nombre: 1 a 4 palabras de letras
    const sinCel = original.replace(CELULAR, " ").replace(/[,.;:!¡]+/g, " ").trim();
    const palabras = sinCel.split(/\s+/).filter(Boolean);
    // "sí, Mateo" -> "Mateo": se quitan el sí y el relleno del comienzo
    while (palabras.length && (AFIRMA.has(plano(palabras[0])) || RELLENO.has(plano(palabras[0])))) palabras.shift();
    if (palabras.length >= 1 && palabras.length <= 4 && palabras.every((p) => /^[\p{L}'-]+$/u.test(p)) && !NIEGA.test(plano(sinCel))) {
      nombre = capitalizar(palabras.join(" "));
    }
  }
  return { nombre: nombre && nombre.length >= 2 ? nombre : null, celular };
}

// Busca nombre y celular que la persona ya haya dicho en la conversación
export function datosConocidos(historial) {
  let nombre = null, celular = null;
  for (const m of historial) {
    if (m.role !== "user") continue;
    nombre = extraerNombre(m.content) ?? nombre;
    celular = extraerCelular(m.content) ?? celular;
  }
  return { nombre, celular };
}

// ---------- Propuesta ----------
// Alias con que el modelo suele nombrar cada servicio (del más específico al más general)
const ALIAS = [
  ["corte-barba", /corte\s*(\+|y|con)\s*barba|combo/],
  ["ritual", /ritual|toalla caliente/],
  ["fade", /fade|degradado|desvanecido/],
  ["nino", /nino|infantil/],
  ["cejas", /ceja/],
  ["barba", /barba/],
  ["corte", /corte/],
];
function servicioMencionado(t) {
  for (const [id, re] of ALIAS) if (re.test(t)) return id;
  return null;
}

const PREGUNTA_AGENDAR = /(agend|reserv|confirm|separ|apart)[^?]*\?/;
// Nico pide los datos para cerrar ("necesito tu nombre y celular para confirmar")
const PIDE_NOMBRE = /tu nombre|a nombre de quien|como te llamas|nombre (completo|para)/;
const PIDE_CELULAR = /celular|tu cel\b|tu numero|telefono/;
const HORA_12 = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\.?/gi;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Hora que pidió la persona: "a la 1", "a las 10:30", "3pm", "4 p. m.".
// Sin a. m./p. m. es ambigua: se devuelven las dos opciones (1 -> 1:00 y 13:00).
export function horasPedidas(texto) {
  const t = plano(texto);
  const m = /\b(?:a la|a las|tipo|como a la|como a las|sobre la|sobre las)\s+(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?\s?m\.?)?/.exec(t)
    ?? /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\.?/.exec(t);
  if (!m) return [];
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  if (m[3]) { const x = aMinutos(`${h}:${String(min).padStart(2, "0")} ${m[3]}. m.`); return x === null ? [] : [aHora(x)]; }
  if (h > 23 || min > 59) return [];
  return h >= 1 && h <= 11 ? [aHora(h * 60 + min), aHora((h + 12) * 60 + min)] : [aHora(h * 60 + min)];
}

// texto: respuesta de Nico ya formateada. consulta: última ver_disponibilidad
// de la sesión { fecha, servicio_id, barbero_id?, libres: [{id, nombre, horas:["13:00"]}] }.
// pedido: último mensaje de la persona (por si pidió una hora y Nico listó varias).
// Devuelve { fecha, hora: "13:00", servicio_id, barbero_id?, falta? } o null si no hay UNA propuesta clara.
export function inferirPropuesta(texto, consulta, barberos, pedido = "") {
  if (!consulta) return null;
  const t = plano(texto);
  const pideNombre = PIDE_NOMBRE.test(t), pideCelular = PIDE_CELULAR.test(t);
  if (!PREGUNTA_AGENDAR.test(t) && !pideNombre && !pideCelular) return null;

  // Una sola hora en el mensaje; o varias, si entre ellas está la que pidió la persona
  const horas = new Set([...String(texto).matchAll(HORA_12)].map((m) => aMinutos(`${m[1]}:${m[2] ?? "00"} ${m[3]}. m.`)).filter((x) => x !== null).map(aHora));
  let hora;
  if (horas.size === 1) hora = [...horas][0];
  else {
    const coinciden = horasPedidas(pedido).filter((h) => horas.has(h));
    if (coinciden.length !== 1) return null;
    hora = coinciden[0];
  }

  // Si menciona un día del mes, debe ser el consultado
  const [, mesC, diaC] = consulta.fecha.split("-").map(Number);
  for (const m of t.matchAll(/\b(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)/g)) {
    if (Number(m[1]) !== diaC || MESES.indexOf(m[2]) + 1 !== mesC) return null;
  }

  // Si nombra un servicio, debe ser el consultado
  const servicio = servicioMencionado(t);
  if (servicio && servicio !== consulta.servicio_id) return null;

  // Barbero: el nombrado en el mensaje (uno solo), o el de la consulta
  const nombrados = barberos.filter((b) => new RegExp(`\\b${plano(b.nombre)}\\b`).test(t));
  if (nombrados.length > 1) return null;
  const barberoId = nombrados[0]?.id ?? consulta.barbero_id ?? null;

  // La hora debe estar libre según la consulta (la agenda lo vuelve a verificar al reservar)
  const conHora = consulta.libres.filter((b) => b.horas.includes(hora) && (!barberoId || b.id === barberoId));
  if (!conHora.length) return null;

  const propuesta = { fecha: consulta.fecha, hora, servicio_id: consulta.servicio_id, barbero_id: barberoId ?? undefined };
  // Si Nico ya pidió los datos, el próximo mensaje se lee como datos (no como "sí")
  const falta = [pideNombre && "nombre", pideCelular && "celular"].filter(Boolean);
  if (falta.length) propuesta.falta = falta;
  return propuesta;
}

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
