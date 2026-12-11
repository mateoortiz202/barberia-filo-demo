// =====================================================================
// proveedores/simulado.mjs — Sin IA: respuestas por palabras clave.
// Sirve para probar la interfaz sin costo. Usa la misma herramienta de
// disponibilidad que la IA, así que las horas que muestra son reales.
// Para agendar de verdad sin IA está el formulario "Reservar".
// =====================================================================
import { ahora, sumarDias, fechaLegible, horaLegible, aMinutos } from "../fechas.mjs";

export async function conversar({ historial, ejecutar }) {
  const texto = String(historial.at(-1)?.content ?? "").toLowerCase();
  const busca = (...p) => p.some((x) => texto.includes(x));

  if (busca("precio", "cuánto", "cuanto", "vale")) {
    return "Corte clásico $30.000, fade $35.000, barba $18.000 y el combo corte + barba $45.000 (modo demo sin IA).";
  }
  if (busca("cita", "turno", "hora", "agendar", "mañana", "hoy", "disponib")) {
    const fecha = busca("hoy") ? ahora().fecha : sumarDias(ahora().fecha, 1);
    const r = await ejecutar("ver_disponibilidad", { fecha, servicio_id: "corte" });
    const b = r.por_barbero?.find((x) => x.horas_libres.length);
    if (!b) return `El ${fechaLegible(fecha)} no tenemos horas libres para corte. Prueba con el botón *Reservar* para ver otros días.`;
    const horas = b.horas_libres.slice(0, 4).map((h) => horaLegible(aMinutos(h))).join(", ");
    return `Para un corte el ${fechaLegible(fecha)}, ${b.barbero} tiene libre: ${horas} (modo demo sin IA: para agendar usa el botón *Reservar*.)`;
  }
  return "¡Hola! Soy Nico 💈 (modo demo sin IA). Pregúntame por precios o por horas libres para mañana.";
}
