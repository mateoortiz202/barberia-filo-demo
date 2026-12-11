// =====================================================================
// limites.mjs — Límite de mensajes a la IA (protege la cuota y el costo).
//
// Dos topes, configurables por variables de entorno:
//   - Por visitante (IP): LIMITE_IA_HORA mensajes por hora (defecto 10).
//   - Global de la demo:   LIMITE_IA_DIA mensajes por día   (defecto 300).
// Se limita por IP y no por sesión, porque crear sesiones nuevas es
// gratis: bastaría con borrar sessionStorage para saltarse el límite.
// En WhatsApp se limita por número ("wa:<número>"). El formulario de
// reserva tiene su propio límite (no usa IA).
// =====================================================================
import { log } from "./registro.mjs";
const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
const POR_HORA = Number(process.env.LIMITE_IA_HORA) || 10;
const POR_DIA = Number(process.env.LIMITE_IA_DIA) || 300;
const MAX_IPS = 10_000; // tope de memoria del registro

// Solo detrás de un proxy confiable (Render, Railway...) se leen cabeceras
// con la IP real. Sin proxy, esas cabeceras las puede inventar cualquiera.
const CONFIAR_PROXY = process.env.TRUST_PROXY === "1";

// Orden de confianza:
// 1. cf-connecting-ip / true-client-ip: las pone Cloudflare (que está delante
//    de Render) y reemplaza lo que mande el visitante.
// 2. x-forwarded-for: último recurso. En Render NO es confiable por sí sola,
//    porque Render agrega la IP real al final sin borrar lo que mandó el
//    visitante, así que el primer valor se puede falsificar.
const CABECERAS_IP = ["cf-connecting-ip", "true-client-ip"];

const usoPorIp = new Map(); // ip -> [marcas de tiempo de la última hora]
let usoGlobal = [];         // marcas de tiempo del último día

export function ipDe(req) {
  if (CONFIAR_PROXY) {
    for (const cabecera of CABECERAS_IP) {
      const valor = req.headers[cabecera];
      if (typeof valor === "string" && valor.trim()) return valor.trim();
    }
    const reenviada = req.headers["x-forwarded-for"];
    if (typeof reenviada === "string" && reenviada) return reenviada.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "desconocida";
}

// IP recortada para los registros: suficiente para notar abusos sin guardar
// la dirección completa del visitante (dato personal).
//   181.52.13.200 -> 181.52.13.x      2800:e2:1a:22::5 -> 2800:e2:1a:x
export function ipParcial(ip) {
  if (ip.startsWith("wa:")) return ip.slice(0, 8) + "xxxx"; // número de WhatsApp: solo el inicio
  const limpia = ip.replace(/^::ffff:/, "");
  if (limpia.includes(".")) return limpia.split(".").slice(0, 3).join(".") + ".x";
  if (limpia.includes(":")) return limpia.split(":").slice(0, 3).join(":") + ":x";
  return "desconocida";
}

// Una línea en los registros del servidor (en Render: pestaña Logs)
function registrar(motivo, ip) {
  log("límite", `visitante ${ipParcial(ip)} bloqueado: ${motivo}`);
}

// Devuelve null si se permite (y registra el uso), o un texto con el motivo.
export function consumirMensajeIA(ip) {
  const ahora = Date.now();

  usoGlobal = usoGlobal.filter((t) => ahora - t < DIA);
  if (usoGlobal.length >= POR_DIA) {
    registrar(`tope diario de la demo (${POR_DIA}/día)`, ip);
    return "La demo alcanzó su límite de mensajes de hoy 🙏. Vuelve mañana o escríbenos por WhatsApp.";
  }

  const recientes = (usoPorIp.get(ip) || []).filter((t) => ahora - t < HORA);
  if (recientes.length >= POR_HORA) {
    registrar(`${POR_HORA}/hora por visitante`, ip);
    const minutos = Math.ceil((HORA - (ahora - recientes[0])) / 60000);
    return `Llegaste al límite de ${POR_HORA} mensajes por hora de esta demo 🙏. Podrás escribirme de nuevo en ${minutos} min. Mientras tanto, puedes agendar con el botón Reservar.`;
  }

  if (!usoPorIp.has(ip) && usoPorIp.size >= MAX_IPS) limpiar(ahora);
  recientes.push(ahora);
  usoPorIp.set(ip, recientes);
  usoGlobal.push(ahora);
  return null;
}

// Borra visitantes sin actividad en la última hora (y, si sigue lleno, el más antiguo)
function limpiar(ahora) {
  for (const [ip, marcas] of usoPorIp) if (ahora - marcas.at(-1) >= HORA) usoPorIp.delete(ip);
  if (usoPorIp.size >= MAX_IPS) usoPorIp.delete(usoPorIp.keys().next().value);
}

// Límite sencillo para el formulario de reservas (no usa IA, pero evita que
// alguien llene la agenda con citas falsas): RESERVAS_HORA por IP (defecto 5).
const RESERVAS_HORA = Number(process.env.RESERVAS_HORA) || 5;
const reservasPorIp = new Map();
export function consumirReserva(ip) {
  const ahora = Date.now();
  const recientes = (reservasPorIp.get(ip) || []).filter((t) => ahora - t < HORA);
  if (recientes.length >= RESERVAS_HORA) {
    registrar(`${RESERVAS_HORA} reservas/hora por formulario`, ip);
    return "Hiciste muchas reservas seguidas. Si necesitas más, escríbenos por WhatsApp.";
  }
  if (reservasPorIp.size >= MAX_IPS) reservasPorIp.delete(reservasPorIp.keys().next().value);
  recientes.push(ahora);
  reservasPorIp.set(ip, recientes);
  return null;
}
