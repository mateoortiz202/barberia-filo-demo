// =====================================================================
// fechas.mjs — Fechas y horas en hora de Colombia (UTC-5, sin horario de
// verano). Todo el sistema trabaja con fechas locales "AAAA-MM-DD" y
// minutos desde la medianoche (ej. 14:30 -> 870), así no hay sorpresas
// con zonas horarias del servidor (Render corre en UTC).
// =====================================================================
const DESFASE_MS = -5 * 60 * 60 * 1000;
export const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Permite fijar "ahora" en las pruebas (AHORA_PRUEBA=2026-12-07T10:00)
const ahoraReal = () => (process.env.AHORA_PRUEBA ? Date.parse(process.env.AHORA_PRUEBA + "-05:00") : Date.now());

// { fecha: "2026-12-07", minutos: 615 } en hora de Colombia
export function ahora() {
  const d = new Date(ahoraReal() + DESFASE_MS);
  return { fecha: d.toISOString().slice(0, 10), minutos: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

export function sumarDias(fecha, n) {
  const d = new Date(fecha + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const diaSemana = (fecha) => DIAS[new Date(fecha + "T00:00:00Z").getUTCDay()];

export function esFechaValida(fecha) {
  return typeof fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fecha) && new Date(fecha + "T00:00:00Z").toISOString().slice(0, 10) === fecha;
}

// Hora escrita -> minutos desde medianoche. Acepta "14:30", "2:30 p. m.",
// "2:30pm", "9 a. m.", "12 p. m." (mediodía). Devuelve null si no es válida.
export const aMinutos = (hora) => {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?\s*m\.?)?$/i.exec(String(hora ?? "").trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const sufijo = m[3]?.toLowerCase();
  if (!sufijo && m[2] === undefined) return null; // "9" a secas es ambiguo
  if (sufijo) {
    if (h < 1 || h > 12) return null;
    if (sufijo === "p" && h < 12) h += 12;
    if (sufijo === "a" && h === 12) h = 0;
  }
  return h < 24 && min < 60 ? h * 60 + min : null;
};
export const aHora = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

// "martes 8 de diciembre"
export function fechaLegible(fecha) {
  const d = new Date(fecha + "T00:00:00Z");
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}

// "2:30 p. m." (formato que se usa en Colombia al hablar)
export function horaLegible(min) {
  const h = Math.floor(min / 60), m = min % 60;
  const h12 = h % 12 || 12;
  return `${h12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "a. m." : "p. m."}`;
}

// Calendario ya calculado para el modelo de IA. Los modelos se equivocan
// al calcular "mañana" o "el próximo viernes"; con esta tabla solo copian.
export function calendarioTexto(dias = 14) {
  const hoy = ahora().fecha;
  return Array.from({ length: dias }, (_, i) => {
    const f = sumarDias(hoy, i);
    const etiqueta = i === 0 ? " (HOY)" : i === 1 ? " (MAÑANA)" : i === 2 ? " (PASADO MAÑANA)" : "";
    return `- ${f}: ${fechaLegible(f)}${etiqueta}`;
  }).join("\n");
}
