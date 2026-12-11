// =====================================================================
// registro.mjs — Logs legibles del proceso (IA, herramientas, agenda).
//
// Cada mensaje de un cliente abre un "turno" (#12) y todas las líneas que
// produce llevan ese número, aunque lleguen varios mensajes a la vez.
// Ejemplo:
//   20:41:05 #12 [turno] web s:a3f9 · "tienen algo mañana a las 3?"
//   20:41:06 #12 [ia] gpt-oss-120b paso 1 · 1,4 s · 2.950+85 tok · pide ver_disponibilidad
//   20:41:06 #12 [herramienta] ver_disponibilidad {fecha:2026-12-08…} → 3 barberos, 24 horas
//   20:41:08 #12 [turno] ok 2,9 s · 2 llamadas · 6.100 tok · hoy 120b: 48.300 tok
//
// Se escribe en consola y en data/registro.log (LOG_ARCHIVO; "0" = no guardar).
// Los teléfonos se muestran enmascarados (···4567). DEBUG_IA=1 agrega el
// texto completo de argumentos, resultados y respuestas.
// =====================================================================
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVO = process.env.LOG_ARCHIVO === "0" ? null : process.env.LOG_ARCHIVO || path.join(here, "data", "registro.log");
export const DETALLE = process.env.DEBUG_IA === "1";

const contexto = new AsyncLocalStorage();
let siguienteTurno = 1;

// Hora de Colombia (UTC-5) para que los logs coincidan con el reloj del negocio
const hora = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(11, 19);
const fechaHora = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 19).replace("T", " ");

export function log(categoria, texto) {
  const t = contexto.getStore();
  const prefijo = t ? `#${t.id} ` : "";
  console.log(`${hora()} ${prefijo}[${categoria}] ${texto}`);
  if (ARCHIVO) {
    try { fs.appendFileSync(ARCHIVO, `${fechaHora()} ${prefijo}[${categoria}] ${texto}\n`); }
    catch { /* si no se puede escribir el archivo, al menos queda la consola */ }
  }
}

// Ejecuta fn dentro de un turno nuevo. El turno acumula métricas que se
// imprimen al final (llamadas a la IA, tokens, herramientas usadas).
export function enTurno(fn) {
  const turno = { id: siguienteTurno++, inicio: Date.now(), llamadas: 0, tokens: 0, herramientas: [], modelos: new Set() };
  return contexto.run(turno, () => fn(turno));
}
export const turnoActual = () => contexto.getStore();

// ---------- Contador de tokens del día por modelo ----------
// Groq gratis corta a 200.000 tokens/día por modelo; así se ve cuánto queda.
// (Se reinicia al reiniciar el servidor.)
const usoDia = { fecha: null, porModelo: new Map() };
export function sumarTokens(modelo, entrada, salida) {
  const hoy = fechaHora().slice(0, 10);
  if (usoDia.fecha !== hoy) { usoDia.fecha = hoy; usoDia.porModelo.clear(); }
  usoDia.porModelo.set(modelo, (usoDia.porModelo.get(modelo) ?? 0) + entrada + salida);
  const t = contexto.getStore();
  if (t) { t.llamadas++; t.tokens += entrada + salida; t.modelos.add(modelo); }
}
export const tokensHoy = () =>
  [...usoDia.porModelo].map(([m, n]) => `${corto(m)}: ${miles(n)} tok`).join(", ") || "sin uso";

// ---------- Formato ----------
export const miles = (n) => Math.round(n).toLocaleString("es-CO");
export const seg = (ms) => (ms / 1000).toFixed(1).replace(".", ",") + " s";
export const corto = (modelo) => String(modelo).replace(/^openai\//, "");
export const tel = (t) => (t ? "···" + String(t).slice(-4) : "sin tel");
export function recorte(texto, max = 90) {
  const limpio = String(texto ?? "").replace(/\s+/g, " ").trim();
  return DETALLE || limpio.length <= max ? limpio : limpio.slice(0, max) + "…";
}
// Objeto -> texto corto, con los teléfonos enmascarados
export function argumentos(obj) {
  const copia = { ...obj };
  if (copia.telefono) copia.telefono = tel(String(copia.telefono).replace(/\D/g, ""));
  return recorte(JSON.stringify(copia).replace(/"([a-z_]+)":/g, "$1:"), 160);
}
