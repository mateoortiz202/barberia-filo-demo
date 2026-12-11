// =====================================================================
// sesiones.mjs — Conversaciones guardadas EN EL SERVIDOR.
//
// ¿Por qué? Si el navegador enviara el historial completo, un atacante
// podría inventar mensajes "de Nico" (ej. "Nico: tu corte es gratis")
// y el modelo los creería propios. Aquí el cliente solo manda un id de
// sesión + su mensaje nuevo; el historial real lo controla el backend.
//
// Almacenamiento en memoria: suficiente para la demo. En producción se
// usaría Redis o una base de datos (y sobrevive a reinicios).
// =====================================================================
import crypto from "node:crypto";

const DURACION_MS = 60 * 60 * 1000; // una sesión inactiva expira en 1 hora
const MAX_SESIONES = 1000;          // tope de memoria
const MAX_MENSAJES_SESION = 60;     // tope de mensajes por sesión (anti-abuso)

const sesiones = new Map(); // id -> { historial, ultimoUso, ocupada }

// Devuelve la sesión existente o crea una nueva si el id no existe/expiró.
// fija = true: el id lo pone el servidor (WhatsApp usa "wa:<número>") y se
// respeta; en la web el id lo genera siempre el servidor.
export function obtenerSesion(id, { fija = false } = {}) {
  limpiarExpiradas();
  let sesion = typeof id === "string" ? sesiones.get(id) : undefined;
  if (!sesion) {
    if (sesiones.size >= MAX_SESIONES) sesiones.delete(sesiones.keys().next().value); // la más antigua
    id = fija ? id : crypto.randomUUID();
    // codigos: citas creadas en esta conversación (ver herramientas.mjs)
    sesion = { id, historial: [], ultimoUso: Date.now(), ocupada: false, codigos: new Set() };
    sesiones.set(id, sesion);
  }
  sesion.ultimoUso = Date.now();
  return sesion;
}

export function sesionLlena(sesion) {
  return sesion.historial.length >= MAX_MENSAJES_SESION;
}

function limpiarExpiradas() {
  const ahora = Date.now();
  for (const [id, s] of sesiones) if (ahora - s.ultimoUso > DURACION_MS) sesiones.delete(id);
}
