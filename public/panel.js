// =====================================================================
// panel.js — Agenda del día para la barbería. Se actualiza sola cada
// 10 segundos y resalta las citas nuevas (ej. una que entró por WhatsApp).
// La clave se guarda solo en esta pestaña (sessionStorage).
// =====================================================================
const $ = (s) => document.querySelector(s);
const pesos = (n) => "$" + n.toLocaleString("es-CO");
const PX_POR_MIN = 1.6;
const CANALES = { whatsapp: "WhatsApp", web: "Chat web (IA)", formulario: "Formulario web", local: "En el local" };

let clave = sessionStorage.getItem("clavePanel") || "";
let fecha = null;          // día mostrado (null = hoy según el servidor)
let hoy = null;
let conocidas = null;      // códigos ya vistos, para resaltar las nuevas

function el(etiqueta, attrs = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "style") Object.assign(e.style, v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const h of hijos.flat()) if (h != null) e.append(h);
  return e;
}
const aMin = (h) => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };
const hora12 = (h) => { const [a, b] = h.split(":").map(Number); return `${a % 12 || 12}${b ? ":" + String(b).padStart(2, "0") : ""} ${a < 12 ? "a. m." : "p. m."}`; };
function sumarDias(f, n) { const d = new Date(f + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

async function cargar() {
  const r = await fetch("/api/panel" + (fecha ? "?fecha=" + fecha : ""), { headers: { "x-clave-panel": clave } });
  if (r.status === 401 || r.status === 503) {
    const j = await r.json();
    sessionStorage.removeItem("clavePanel");
    $("#contenido").hidden = true;
    $("#acceso").hidden = false;
    $("#error-clave").textContent = clave ? j.error : "";
    return;
  }
  const j = await r.json();
  $("#acceso").hidden = true;
  $("#contenido").hidden = false;
  hoy ??= j.fecha;
  fecha = j.fecha;
  pintar(j);
}

function pintar({ fecha_legible, negocio, barberos, citas }) {
  $("#titulo-fecha").textContent = fecha_legible + (fecha === hoy ? " · hoy" : "");

  // Resumen del día
  const porCanal = (c) => citas.filter((x) => x.canal === c).length;
  const enLinea = citas.filter((x) => x.canal !== "local");
  $("#resumen").replaceChildren(
    el("div", { class: "dato" }, el("b", {}, String(citas.length)), el("span", {}, "citas del día")),
    el("div", { class: "dato" }, el("b", {}, String(enLinea.length)), el("span", {}, "agendadas solas (web y WhatsApp)")),
    el("div", { class: "dato" }, el("b", {}, String(porCanal("whatsapp"))), el("span", {}, "por WhatsApp")),
    el("div", { class: "dato" }, el("b", {}, pesos(citas.reduce((a, c) => a + (c.precio || 0), 0))), el("span", {}, "ingresos estimados")));

  // Rango de horas del día (el horario más amplio de la semana, para que no salte)
  const nombreDia = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][new Date(fecha + "T00:00:00Z").getUTCDay()];
  const horarios = Object.values(negocio.horario).filter(Boolean);
  const inicio = Math.min(...horarios.map((h) => aMin(h[0])));
  const fin = Math.max(...horarios.map((h) => aMin(h[1])));
  const alto = (fin - inicio) * PX_POR_MIN;
  const agenda = $("#agenda");
  agenda.style.setProperty("--columnas", barberos.length);
  agenda.style.setProperty("--alto", alto);
  agenda.style.setProperty("--hora-px", `${60 * PX_POR_MIN}px`);

  const horas = el("div", { class: "horas-col" });
  for (let m = inicio; m <= fin; m += 60) horas.append(el("span", { style: { top: `${(m - inicio) * PX_POR_MIN}px` } }, hora12(`${m / 60}:00`)));

  const nuevas = new Set();
  if (conocidas) for (const c of citas) if (!conocidas.has(c.codigo)) nuevas.add(c.codigo);
  conocidas = new Set(citas.map((c) => c.codigo));

  const abierto = negocio.horario[nombreDia];
  const cabezas = barberos.map((b) => {
    const trabaja = abierto && b.dias.includes(nombreDia);
    return el("div", { class: "col-cabeza" + (trabaja ? "" : " libre") }, b.nombre, el("small", {}, trabaja ? `${citas.filter((c) => c.barbero_id === b.id).length} citas` : "No trabaja hoy"));
  });
  const columnas = barberos.map((b) => {
    const trabaja = abierto && b.dias.includes(nombreDia);
    return el("div", { class: "columna" + (trabaja ? "" : " no-trabaja") },
      citas.filter((c) => c.barbero_id === b.id).map((c) =>
        el("div", {
          class: `bloque c-${c.canal}` + (nuevas.has(c.codigo) ? " nueva" : "") + (aMin(c.hora_fin) - aMin(c.hora) <= 20 ? " corta" : ""),
          style: { top: `${(aMin(c.hora) - inicio) * PX_POR_MIN}px`, height: `${(aMin(c.hora_fin) - aMin(c.hora)) * PX_POR_MIN - 3}px` },
          title: `${c.cliente} · ${c.servicio} · ${hora12(c.hora)}–${hora12(c.hora_fin)} · ${CANALES[c.canal]}${c.telefono ? " · " + c.telefono : ""} · ${c.codigo}`,
        }, el("b", {}, `${hora12(c.hora)} · ${c.cliente}` + (aMin(c.hora_fin) - aMin(c.hora) <= 20 ? ` · ${c.servicio}` : "")),
          aMin(c.hora_fin) - aMin(c.hora) > 20 ? el("span", {}, `${c.servicio}${c.canal === "local" ? "" : " · " + CANALES[c.canal]}`) : null)));
  });

  agenda.replaceChildren(el("div", { class: "col-cabeza" }), ...cabezas, horas, ...columnas);

  // Línea de "ahora" (solo hoy)
  if (fecha === hoy) {
    const d = new Date(Date.now() - 5 * 3600e3); // hora de Colombia
    const ahora = d.getUTCHours() * 60 + d.getUTCMinutes();
    if (ahora >= inicio && ahora <= fin) {
      const cabezaAlto = agenda.querySelector(".col-cabeza").offsetHeight;
      agenda.append(el("div", { class: "linea-ahora", style: { top: `${cabezaAlto + (ahora - inicio) * PX_POR_MIN}px` } }));
    }
  }
  if (nuevas.size) document.title = `(${nuevas.size}) Nueva cita · Panel Filo`;
}

$("#acceso").addEventListener("submit", (e) => {
  e.preventDefault();
  clave = $("#clave").value;
  sessionStorage.setItem("clavePanel", clave);
  cargar();
});
$("#anterior").addEventListener("click", () => { fecha = sumarDias(fecha, -1); conocidas = null; cargar(); });
$("#siguiente").addEventListener("click", () => { fecha = sumarDias(fecha, 1); conocidas = null; cargar(); });
$("#hoy").addEventListener("click", () => { fecha = hoy; conocidas = null; cargar(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) document.title = "Panel del barbero · Barbería Filo"; });

cargar();
setInterval(() => { if (!$("#contenido").hidden) cargar(); }, 10_000);
