// =====================================================================
// pagina.js · Página de Filo. Usa las mismas APIs del servidor:
//   GET /api/negocio, GET /api/disponibilidad, POST /api/chat.
// Seguridad: todo texto que llega del servidor o de la IA se pinta con
// textContent (nunca innerHTML). innerHTML solo se usa con SVG propio.
// =====================================================================
import { cabeza, barbero, ANTES, DESPUES, RESULTADO } from "./ilustra.js";
import { planoSVG } from "./barrio.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const QUIETO = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TACTIL = matchMedia("(hover: none), (pointer: coarse)").matches;
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const ORDEN = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const pesos = (n) => "$" + n.toLocaleString("es-CO");
const limitar = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const suave = (t) => t * t * (3 - 2 * t);

function el(etiqueta, attrs = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const h of hijos.flat()) if (h != null && h !== false) e.append(h);
  return e;
}

// ---------- Fechas y horas (Colombia) ----------
const aMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
function hora12(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "a. m." : "p. m."}`;
}
function sumarDias(fecha, n) { const d = new Date(fecha + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const diaDe = (fecha) => DIAS[new Date(fecha + "T00:00:00Z").getUTCDay()];
const fechaLarga = (fecha) => { const d = new Date(fecha + "T00:00:00Z"); return `${diaDe(fecha)} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };
// Hora real de Medellín (o ?hora=21.5 para probar)
function ahoraMedellin() {
  const prueba = new URLSearchParams(location.search).get("hora");
  const partes = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Bogota", hour: "numeric", minute: "numeric", weekday: "long", hourCycle: "h23" })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  const dia = DIAS[["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].indexOf(partes.weekday)];
  const horas = prueba != null && !isNaN(+prueba) ? limitar(+prueba, 0, 23.99) : +partes.hour + +partes.minute / 60;
  return { dia, horas, minutos: Math.round(horas * 60) };
}

// ---------- Estado compartido ----------
const estado = { datos: null, servicio: "corte", barbero: null, fecha: null };
const waLink = (texto) => `https://wa.me/${estado.datos?.negocio?.whatsapp || "573000000000"}?text=${encodeURIComponent(texto)}`;
function ponerWhatsApp() { $$("[data-wa]").forEach((a) => (a.href = waLink("Hola, quiero agendar un corte en Filo."))); }

// =====================================================================
// INICIO · pasar la máquina: dos dibujos con el mismo encuadre; el de
// "antes" se pinta en un lienzo encima y se borra por cuadros donde pasa
// el mouse o el dedo. El título "después" va recortado a los cuadros ya
// limpios. Si nadie toca, se limpia solo (8 s, 1,6 s en táctil).
// =====================================================================
function inicio() {
  const sec = $(".hero"), fig = $("[data-cabeza-despues]"), barra = $("[data-barra]");
  const antes = $("[data-texto-antes]"), clon = $("[data-texto-despues]");
  const pista = $("[data-pista]"), maquina = $("[data-maquina]"), tema = $('meta[name="theme-color"]');
  fig.innerHTML = cabeza(DESPUES);
  clon.innerHTML = antes.innerHTML; // copia de nuestro propio marcado (sin datos externos)
  $$("[id]", clon).forEach((n) => n.removeAttribute("id"));

  const terminar = () => {
    fig.style.visibility = "";
    sec.dataset.estado = barra.dataset.estado = "despues";
    clon.style.clipPath = "none";
    pista.classList.add("fuera");
    maquina.classList.remove("visible");
    sec.classList.remove("con-maquina");
    tema?.setAttribute("content", "#f4efe6");
  };
  if (QUIETO) { terminar(); return { copiarTexto: () => (clon.innerHTML = antes.innerHTML) }; }

  const CFG = { celda: 54, pincel: TACTIL ? 70 : 92, durCelda: 0.45, esperaInicio: TACTIL ? 1.6 : 8, esperaRetoma: 4.5, durAuto: 2.6 };
  const COLOR_ANTES = "#13202e";
  const lienzo = el("canvas", { "aria-hidden": "true" });
  sec.insertBefore(lienzo, sec.querySelector(".hero-textos"));
  const ctx = lienzo.getContext("2d");
  // "antes" y "después" se hornean en dos lienzos con la MISMA llamada a drawImage: mismo encuadre al
  // píxel mientras se limpia. La figura del DOM queda oculta hasta que se termina de limpiar.
  const off = document.createElement("canvas"), octx = off.getContext("2d");
  const offD = document.createElement("canvas"), dctx = offD.getContext("2d");
  const svgImg = (svg) => { const i = new Image(); i.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })); return i; };
  const img = svgImg(cabeza(ANTES)), imgD = svgImg(cabeza(DESPUES));

  let W = 0, H = 0, dpr = 1, cols = 0, filas = 0, cw = 0, ch = 0, total = 0;
  let inicioCelda = null, alfa = null, frontera = [], enFrontera = null;
  let limpias = 0, ultimaEntrada = performance.now() / 1000, auto = false, ritmo = 0, acum = 0, listo = false, terminado = false, raf = 0;
  const ptr = { x: 0, y: 0, px: 0, py: 0, nuevo: false };

  function hornear() {
    const r = sec.getBoundingClientRect();
    const nW = Math.max(1, r.width), nH = Math.max(1, r.height);
    dpr = Math.min(2, devicePixelRatio || 1);
    W = nW; H = nH;
    lienzo.width = off.width = offD.width = Math.round(W * dpr); lienzo.height = off.height = offD.height = Math.round(H * dpr);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.fillStyle = COLOR_ANTES; octx.fillRect(0, 0, W, H);
    // mismo recuadro, redondeado a píxeles físicos, para las dos imágenes
    const f = fig.getBoundingClientRect();
    const caja = [f.left - r.left, f.top - r.top, f.width, f.height].map((v) => Math.round(v * dpr));
    octx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.clearRect(0, 0, offD.width, offD.height);
    if (img.naturalWidth) octx.drawImage(img, ...caja);
    if (imgD.naturalWidth) dctx.drawImage(imgD, ...caja);
    grilla();
    repintar();
  }
  function grilla() {
    const vC = cols, vF = filas, vI = inicioCelda;
    cols = Math.max(8, Math.round(W / CFG.celda)); cw = W / cols;
    filas = Math.max(6, Math.round(H / cw)); ch = H / filas; total = cols * filas;
    inicioCelda = new Float64Array(total).fill(-1); alfa = new Float32Array(total).fill(1); enFrontera = new Uint8Array(total); frontera = []; limpias = 0;
    if (vI) for (let r = 0; r < filas; r++) for (let c = 0; c < cols; c++) { // conservar lo limpiado al cambiar de tamaño
      const s = Math.min(vF - 1, Math.floor((r + 0.5) / filas * vF)) * vC + Math.min(vC - 1, Math.floor((c + 0.5) / cols * vC));
      if (vI[s] >= 0) { inicioCelda[r * cols + c] = 0; alfa[r * cols + c] = 0; limpias++; }
    }
    for (let i = 0; i < total; i++) if (inicioCelda[i] >= 0) vecinos(i);
  }
  function celda(i) {
    const c = i % cols, r = (i / cols) | 0;
    const x = Math.floor(c * cw * dpr), y = Math.floor(r * ch * dpr);
    return [x, y, Math.ceil((c + 1) * cw * dpr) - x, Math.ceil((r + 1) * ch * dpr) - y];
  }
  function pintar(i) {
    const [x, y, w, h] = celda(i);
    ctx.clearRect(x, y, w, h);
    if (alfa[i] < 0.997) ctx.drawImage(offD, x, y, w, h, x, y, w, h); // el "después", mismo encuadre
    if (alfa[i] <= 0.003) return;
    ctx.globalAlpha = alfa[i]; ctx.drawImage(off, x, y, w, h, x, y, w, h); ctx.globalAlpha = 1;
  }
  function repintar() { ctx.clearRect(0, 0, lienzo.width, lienzo.height); for (let i = 0; i < total; i++) pintar(i); recorteTexto(); }
  function meter(c, r) {
    if (c < 0 || r < 0 || c >= cols || r >= filas) return;
    const i = r * cols + c; if (enFrontera[i] || inicioCelda[i] >= 0) return; enFrontera[i] = 1; frontera.push(i);
  }
  function vecinos(i) { const c = i % cols, r = (i / cols) | 0; meter(c - 1, r); meter(c + 1, r); meter(c, r - 1); meter(c, r + 1); }
  function limpiar(i, t) { if (i < 0 || i >= total || inicioCelda[i] >= 0) return; inicioCelda[i] = t; limpias++; vecinos(i); }
  function pincel(x, y, t) {
    const R = CFG.pincel;
    const c0 = Math.max(0, Math.floor((x - R) / cw)), c1 = Math.min(cols - 1, Math.floor((x + R) / cw));
    const r0 = Math.max(0, Math.floor((y - R) / ch)), r1 = Math.min(filas - 1, Math.floor((y + R) / ch));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const d = Math.hypot((c + 0.5) * cw - x, (r + 0.5) * ch - y) / R;
      if (d > 1 || (d > 0.35 && Math.random() > (1 - d) * 0.9)) continue; // borde mordido, como pasada de máquina
      limpiar(r * cols + c, t + d * 0.1);
    }
  }
  function sacarFrontera(t) {
    while (frontera.length) {
      const k = (Math.random() * frontera.length) | 0, i = frontera[k];
      frontera[k] = frontera[frontera.length - 1]; frontera.pop();
      if (inicioCelda[i] < 0) { limpiar(i, t); return true; }
    }
    for (let i = 0; i < total; i++) if (inicioCelda[i] < 0) { limpiar(i, t); return true; }
    return false;
  }

  // El texto "después" se ve solo en los cuadros ya limpios (más de la mitad)
  let firma = -1;
  function recorteTexto() {
    const r = sec.getBoundingClientRect(), t = clon.getBoundingClientRect();
    let d = "", cuenta = 0;
    const c0 = Math.max(0, Math.floor((t.left - r.left) / cw)), c1 = Math.min(cols - 1, Math.floor((t.right - r.left) / cw));
    const f0 = Math.max(0, Math.floor((t.top - r.top) / ch)), f1 = Math.min(filas - 1, Math.floor((t.bottom - r.top) / ch));
    for (let f = f0; f <= f1; f++) for (let c = c0; c <= c1; c++) {
      const i = f * cols + c;
      if (alfa[i] < 0.5) {
        cuenta += i;
        const x = c * cw + r.left - t.left, y = f * ch + r.top - t.top;
        d += `M${x.toFixed(1)} ${y.toFixed(1)}h${(cw + 0.6).toFixed(1)}v${(ch + 0.6).toFixed(1)}h${(-cw - 0.6).toFixed(1)}Z`;
      }
    }
    if (cuenta === firma) return;
    firma = cuenta;
    clon.style.clipPath = d ? `path("${d}")` : 'path("M0 0")';
  }

  function cuadro(ms) {
    raf = 0;
    const t = ms / 1000;
    if (ptr.nuevo) { // relleno el camino entre dos lecturas del puntero
      const dx = ptr.x - ptr.px, dy = ptr.y - ptr.py, n = Math.min(24, Math.max(1, Math.ceil(Math.hypot(dx, dy) / (cw * 0.6))));
      for (let s = 1; s <= n; s++) pincel(ptr.px + dx * s / n, ptr.py + dy * s / n, t);
      ptr.px = ptr.x; ptr.py = ptr.y; ptr.nuevo = false;
    }
    const quieto = t - ultimaEntrada;
    if (!auto && limpias < total && quieto > (limpias ? CFG.esperaRetoma : CFG.esperaInicio)) {
      auto = true; acum = 0; ritmo = Math.max(12, (total - limpias) / CFG.durAuto);
      if (!frontera.length) limpiar(((filas * 0.45) | 0) * cols + ((cols * 0.72) | 0), t);
    }
    if (auto) { acum += ritmo / 60; while (acum >= 1) { acum--; if (!sacarFrontera(t)) break; } }
    let vivos = 0, sumaLimpia = 0;
    for (let i = 0; i < total; i++) {
      if (inicioCelda[i] < 0) continue;
      const a = 1 - suave(limitar((t - inicioCelda[i]) / CFG.durCelda));
      if (a !== alfa[i]) { alfa[i] = a; pintar(i); }
      if (a > 0) vivos++;
      sumaLimpia++;
    }
    recorteTexto();
    const avance = sumaLimpia / total;
    const estadoNuevo = avance > 0.55 ? "despues" : "antes";
    if (barra.dataset.estado !== estadoNuevo) { sec.dataset.estado = barra.dataset.estado = estadoNuevo; tema?.setAttribute("content", estadoNuevo === "despues" ? "#f4efe6" : "#13202e"); }
    if (limpias > 3) pista.classList.add("fuera");
    // al terminar, el lienzo se queda mostrando el "después" (mismo encuadre al píxel que el "antes");
    // el cambio a la figura del DOM se hace en el primer cambio de tamaño, donde no se nota.
    if (limpias >= total && !vivos) { terminado = true; terminar(); fig.style.visibility = "hidden"; return; }
    pedir();
  }
  function pedir() { if (!raf && !terminado && listo) raf = requestAnimationFrame(cuadro); }

  function mover(ev) {
    if (terminado) return;
    const r = sec.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    if (!ptr.tiene) { ptr.px = x; ptr.py = y; ptr.tiene = true; }
    ptr.x = x; ptr.y = y; ptr.nuevo = true;
    ultimaEntrada = performance.now() / 1000; auto = false;
    maquina.style.transform = `translate(${x - 23}px, ${y - 14}px) rotate(-14deg)`;
    maquina.classList.add("visible");
    pedir();
  }
  sec.addEventListener("pointermove", mover);
  sec.addEventListener("pointerdown", (ev) => { ptr.tiene = false; mover(ev); });
  sec.addEventListener("pointerleave", () => { ptr.tiene = false; maquina.classList.remove("visible"); });
  sec.addEventListener("pointerup", (ev) => { if (ev.pointerType !== "mouse") { ptr.tiene = false; maquina.classList.remove("visible"); } });
  if (!TACTIL) sec.classList.add("con-maquina");
  $("[data-pista-texto]").textContent = TACTIL ? "Desliza el dedo por el pelo" : "Pasa la máquina por el pelo";

  let medida = 0;
  const obs = new ResizeObserver(() => {
    if (terminado) { lienzo.remove(); fig.style.visibility = ""; obs.disconnect(); return; }
    cancelAnimationFrame(medida); medida = requestAnimationFrame(() => { hornear(); pedir(); });
  });
  obs.observe(sec);
  const arrancar = () => { listo = true; ultimaEntrada = performance.now() / 1000; hornear(); fig.style.visibility = "hidden"; pedir(); };
  Promise.all([img.decode(), imgD.decode()]).then(() => document.fonts?.ready).then(arrancar, terminar);
  return { copiarTexto: () => { clon.innerHTML = antes.innerHTML; firma = -1; if (terminado) clon.style.clipPath = "none"; } };
}

// =====================================================================
// SERVICIOS · las guardas: cada servicio pasa la máquina por la cabeza y
// el precio y la duración ruedan como rodillos.
// =====================================================================
const CORTOS = { corte: "Clásico", fade: "Fade", barba: "Barba", "corte-barba": "Corte y barba", ritual: "Ritual", nino: "Niño", cejas: "Cejas" };

function rodillos(cont, texto, unidad = "") {
  const molde = texto.replace(/\d/g, "9");
  if (cont.dataset.molde !== molde) {
    cont.dataset.molde = molde;
    let k = 0;
    cont.replaceChildren(...[...texto].map((ch) => /\d/.test(ch)
      ? el("span", { class: "rod", style: `--k:${k++}` }, el("i", {}, Array.from({ length: 10 }, (_, d) => el("span", {}, String(d)))))
      : el("span", { class: "fijo" }, ch)), ...(unidad ? [el("span", { class: "unidad" }, unidad)] : []));
    cont.offsetHeight; // fija el 0 antes de rodar
  }
  const cols = $$(".rod i", cont);
  [...texto].filter((c) => /\d/.test(c)).forEach((d, i) => (cols[i].style.transform = `translateY(-${d}em)`));
  cont.setAttribute("aria-label", texto + (unidad ? " " + unidad : ""));
  $$(":scope > *", cont).forEach((n) => n.setAttribute("aria-hidden", "true"));
}

function servicios() {
  const { servicios: lista } = estado.datos;
  const guardas = $("[data-guardas]"), actual = $("[data-capa-actual]"), nueva = $("[data-capa-nueva]"), barrido = $("[data-barrido]"), escenario = $("[data-escenario]");
  // el escenario es marino: la capa va en noche para que el cuerpo se vea
  const dibujo = (id) => cabeza({ ...DESPUES, barba: "sombra", ...RESULTADO[id], capa: "#13202e" });
  actual.innerHTML = dibujo(estado.servicio);
  let animacion = null;

  const botones = lista.map((s, i) => el("button", {
    class: "guarda", type: "button", role: "radio", "aria-checked": String(s.id === estado.servicio), tabindex: s.id === estado.servicio ? "0" : "-1",
    "aria-label": `${s.nombre}, ${pesos(s.precio)}, ${s.duracion} minutos`, "data-id": s.id,
    onclick: () => elegir(s.id, true),
  }, el("b", {}, String(i)), el("small", {}, CORTOS[s.id] || s.nombre)));
  guardas.replaceChildren(...botones);
  guardas.addEventListener("keydown", (e) => {
    const i = botones.findIndex((b) => b.dataset.id === estado.servicio);
    const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!paso) return;
    e.preventDefault();
    const b = botones[(i + paso + botones.length) % botones.length];
    b.focus(); elegir(b.dataset.id, true);
  });

  function pintarDatos() {
    const s = lista.find((x) => x.id === estado.servicio);
    $("[data-servicio-nombre]").textContent = s.nombre;
    $("[data-servicio-desc]").textContent = s.descripcion;
    rodillos($("[data-precio]"), pesos(s.precio));
    rodillos($("[data-duracion]"), String(s.duracion), "min");
    botones.forEach((b) => { const si = b.dataset.id === s.id; b.setAttribute("aria-checked", String(si)); b.tabIndex = si ? 0 : -1; });
  }

  function elegir(id, conCorte) {
    if (id === estado.servicio && conCorte) return;
    estado.servicio = id;
    pintarDatos();
    sincronizarServicioAgenda?.();
    if (!conCorte || QUIETO) { actual.innerHTML = dibujo(id); return; }
    if (animacion) { animacion.forEach((a) => a.finish()); }
    nueva.innerHTML = dibujo(id);
    // La línea del corte va pegada a la cuchilla: los dos recorren el mismo trayecto en px con la misma curva.
    // La cuchilla está a 0,17 del alto de la máquina (dientes del viewBox 120x60, y 4..16).
    const alto = escenario.clientHeight, hb = barrido.offsetHeight, filo = 0.17 * hb;
    const y0 = -(hb - filo) - 2, y1 = alto + filo + 2; // de oculta arriba a oculta abajo
    const op = { duration: 1250, easing: "cubic-bezier(.45,.05,.25,1)", fill: "forwards" };
    animacion = [
      nueva.animate([{ clipPath: `inset(0 0 ${alto - y0}px 0)` }, { clipPath: `inset(0 0 ${alto - y1}px 0)` }], op),
      barrido.animate([{ transform: `translate(-50%, ${y0 - filo}px)` }, { transform: `translate(-50%, ${y1 - filo}px)` }], op),
    ];
    animacion[0].onfinish = () => {
      actual.innerHTML = nueva.innerHTML;
      animacion.forEach((a) => a.cancel());
      animacion = null;
    };
  }
  pintarDatos();
  servicios.elegir = elegir;
  $("[data-ver-cupos]").addEventListener("click", () => { estado.barbero = null; agendaCargar?.(); });
}

// =====================================================================
// BARBEROS · reaccionan al pasar o tocar (guiño, vapor, tijera)
// =====================================================================
function barberos() {
  const iniciales = ["L", "M", "M", "J", "V", "S", "D"];
  const cont = $("[data-barberos]");
  cont.replaceChildren(...estado.datos.barberos.map((b) => {
    const fig = el("figure", { "aria-hidden": "true" });
    fig.innerHTML = barbero(b.id); // SVG propio
    const tarjeta = el("article", { class: "barbero", "data-id": b.id, tabindex: "0", "aria-label": `${b.nombre}, ${b.especialidad}` },
      fig,
      el("h3", {}, b.nombre),
      el("p", { class: "esp" }, b.especialidad),
      el("div", { class: "dias-trabajo", "aria-label": "Trabaja: " + b.dias.join(", ") },
        ORDEN.map((d, i) => el("span", { class: b.dias.includes(d) ? "si" : "", title: d, "aria-hidden": "true" }, iniciales[i]))),
      el("a", { class: "btn borde chico", href: "#agenda", onclick: () => { estado.barbero = b.id; agendaCargar?.(); } }, `Ver cupos de ${b.nombre}`));
    let reloj = 0;
    const activar = (si) => tarjeta.classList.toggle("reacciona", si);
    tarjeta.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") activar(true); });
    tarjeta.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") activar(false); });
    tarjeta.addEventListener("focusin", () => activar(true));
    tarjeta.addEventListener("focusout", () => activar(false));
    tarjeta.addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      clearTimeout(reloj);
      activar(true);
      reloj = setTimeout(() => activar(false), 2600);
    });
    return tarjeta;
  }));
}

// =====================================================================
// AGENDA · línea del día con los cupos libres reales (/api/disponibilidad)
// Tocar un cupo abre a Nico con la cita ya escrita.
// =====================================================================
let agendaCargar = null, sincronizarServicioAgenda = null;

function agenda() {
  const { negocio, servicios: lista } = estado.datos;
  const dias = $("[data-dias]"), linea = $("[data-linea]"), marco = $(".linea-marco"), falla = $("[data-agenda-falla]"), sel = $("[data-agenda-servicio]");
  const abre = (f) => Boolean(negocio.horario[diaDe(f)]);
  const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(estado.datos.hoy, i));
  estado.fecha = fechas.find(abre);

  sel.replaceChildren(...lista.map((s) => el("option", { value: s.id }, `${s.nombre} · ${s.duracion} min`)));
  sel.value = estado.servicio;
  sel.addEventListener("change", () => { servicios.elegir?.(sel.value, false); cargar(); });
  sincronizarServicioAgenda = () => { if (sel.value !== estado.servicio) { sel.value = estado.servicio; cargar(); } };

  function pintarDias() {
    dias.replaceChildren(...fechas.map((f, i) => {
      const d = new Date(f + "T00:00:00Z");
      return el("button", { class: "dia", type: "button", role: "tab", "aria-selected": String(f === estado.fecha), disabled: !abre(f),
        "aria-label": `${i === 0 ? "hoy, " : i === 1 ? "mañana, " : ""}${fechaLarga(f)}${abre(f) ? "" : ", cerrado"}`,
        onclick: () => { estado.fecha = f; pintarDias(); cargar(); } },
      el("small", {}, i === 0 ? "hoy" : i === 1 ? "mañana" : diaDe(f).slice(0, 3)), el("b", {}, d.getUTCDate()), el("small", {}, MESES[d.getUTCMonth()].slice(0, 3)));
    }));
    const i = fechas.indexOf(estado.fecha);
    $("[data-agenda-dia]").textContent = i === 0 ? "de hoy" : i === 1 ? "de mañana" : "del " + fechaLarga(estado.fecha);
  }

  let pedido = 0;
  async function cargar() {
    const mio = ++pedido;
    falla.hidden = true;
    linea.replaceChildren(el("p", { class: "linea-vacia" }, "Buscando cupos…"));
    const s = lista.find((x) => x.id === estado.servicio);
    try {
      const control = new AbortController();
      const reloj = setTimeout(() => control.abort(), 8000);
      const r = await fetch(`/api/disponibilidad?${new URLSearchParams({ fecha: estado.fecha, servicio: estado.servicio })}`, { signal: control.signal });
      clearTimeout(reloj);
      const j = await r.json();
      if (mio !== pedido) return;
      if (!r.ok) throw new Error(j.error || "sin agenda");
      pintarLinea(j, s);
    } catch {
      if (mio !== pedido) return;
      linea.replaceChildren(el("p", { class: "linea-vacia" }, "La agenda no respondió."));
      $("[data-wa]", falla).href = waLink(`Hola, ¿qué cupos tienen el ${fechaLarga(estado.fecha)} para ${s.nombre.toLowerCase()}?`);
      falla.hidden = false;
    }
  }
  agendaCargar = cargar;

  const pistaDesliza = $("[data-linea-pista]");
  function bordeMarco() { // avisa con un borde que sigue más a la derecha
    const falta = marco.scrollWidth - marco.clientWidth - marco.scrollLeft;
    marco.classList.toggle("sigue", falta > 4);
  }
  marco.addEventListener("scroll", bordeMarco, { passive: true });
  function pintarLinea(r, s) {
    if (!r.abierto) { linea.replaceChildren(el("p", { class: "linea-vacia" }, "Ese día no abrimos.")); return; }
    const [ini, fin] = negocio.horario[diaDe(r.fecha)].map(aMin);
    const pct = (m) => ((m - ini) / (fin - ini)) * 100;
    const media = (fin - ini) / 30;
    // revisión 1: que el día quepa en el marco si se puede (42-60 px por media hora); si no cabe, se desliza con aviso
    const porMedia = Math.min(60, Math.max(42, (marco.clientWidth - 196) / media));
    linea.style.minWidth = `${Math.ceil(196 + media * porMedia)}px`;
    const marcas = [];
    for (let m = Math.ceil(ini / 60) * 60; m <= fin; m += 60) {
      const h = Math.floor(m / 60);
      marcas.push(el("span", { class: "marca-hora", style: `left:${pct(m)}%` }, h === 12 ? "12 m." : hora12(`${h}:00`)));
    }
    const filas = [el("div", { class: "fila regla" }, el("span", { class: "fila-nombre" }), el("div", { class: "pista-dia" }, marcas))];
    const chips = [];
    let hayAlguno = false;
    for (const b of r.barberos) {
      // en punto y media; un cuarto suelto (9:45) entra si no tiene vecino a 15 min
      const libres = new Set(b.horas.map(aMin));
      const horas = b.horas.filter((h) => { const m = aMin(h); return m % 30 === 0 || (!libres.has(m - 15) && !libres.has(m + 15)); });
      hayAlguno ||= horas.length > 0;
      const pista = el("div", { class: "pista-dia" }, horas.map((h) => {
        const chip = el("button", { class: "cupo entra", type: "button", style: `left:${pct(aMin(h))}%`, "aria-label": `${hora12(h)} con ${b.nombre}`,
          onclick: () => proponer(s, b, r.fecha, h) }, hora12(h).replace(/ [ap]\. m\./, ""));
        chips.push(chip);
        return chip;
      }));
      filas.push(el("div", { class: "fila" + (estado.barbero && estado.barbero !== b.id ? " atenuada" : ""), "data-id": b.id },
        el("span", { class: "fila-nombre" }, b.nombre, el("small", {}, horas.length ? `${horas.length} cupos` : "sin cupos")), pista));
    }
    if (!r.barberos.length) filas.push(el("p", { class: "linea-vacia" }, "Ese día no trabaja ningún barbero."));
    else if (!hayAlguno) filas.push(el("p", { class: "linea-vacia" }, r.fecha === estado.datos.hoy ? "Por hoy ya no quedan cupos. Mira mañana." : "No quedan cupos ese día. Prueba otro."));
    // marca de "ahora" en la línea de hoy
    const ahora = ahoraMedellin();
    const marcaAhora = r.fecha === estado.datos.hoy && ahora.minutos > ini && ahora.minutos < fin ? el("div", { class: "ahora" }, el("span", {}, "ahora")) : null;
    if (marcaAhora) filas.push(marcaAhora);
    linea.replaceChildren(...filas);
    if (marcaAhora) { // se ubica sobre la pista real (la columna del nombre cambia en celular)
      const ref = $(".pista-dia", linea);
      marcaAhora.style.left = `${ref.offsetLeft + (ref.offsetWidth * pct(ahora.minutos)) / 100}px`;
    }
    // los cupos aparecen en orden, como si se fueran llenando los huecos
    chips.forEach((c, i) => setTimeout(() => c.classList.remove("entra"), QUIETO ? 0 : 120 + Math.min(i, 40) * 22));
    // en pantallas angostas, llevar la línea al primer cupo
    const primero = chips[0];
    marco.scrollLeft = 0;
    requestAnimationFrame(() => {
      const desborda = marco.scrollWidth > marco.clientWidth + 2;
      if (pistaDesliza) pistaDesliza.hidden = !desborda;
      if (desborda && primero) marco.scrollLeft = Math.max(0, primero.offsetLeft + primero.parentElement.offsetLeft - primero.parentElement.parentElement.firstElementChild.offsetWidth - 24);
      bordeMarco();
    });
  }

  function proponer(s, b, fecha, h) {
    const cuando = fecha === estado.datos.hoy ? `hoy ${fechaLarga(fecha)}` : fecha === sumarDias(estado.datos.hoy, 1) ? `mañana ${fechaLarga(fecha)}` : `el ${fechaLarga(fecha)}`;
    abrirChat(`Hola Nico, quiero ${s.nombre.toLowerCase()} con ${b.nombre} ${cuando} a las ${hora12(h)}, ¿me lo apartas?`);
  }

  pintarDias();
  // cargar cuando la sección se acerca (no gasta la API si nadie baja)
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); cargar(); } }, { rootMargin: "800px 0px" });
  io.observe($("#agenda"));
}

// =====================================================================
// VISÍTANOS · horario, estado real y la manzana (3D al acercarse)
// =====================================================================
function visitanos() {
  const { negocio } = estado.datos;
  const ahora = ahoraMedellin();
  $("[data-direccion]").textContent = negocio.direccion;
  $("[data-pie-dir]").textContent = `${negocio.nombre} · ${negocio.direccion} · ${negocio.ciudad}`;
  $("[data-pagos]").textContent = "Medios de pago: " + negocio.pagos;
  $("[data-politicas]").replaceChildren(...Object.values(negocio.politicas).map((p) => el("li", {}, p)));
  $("[data-horario]").replaceChildren(...ORDEN.map((d) => {
    const h = negocio.horario[d];
    return el("tr", { class: d === ahora.dia ? "hoy" : "" }, el("td", {}, d), el("td", {}, h ? `${hora12(h[0])} a ${hora12(h[1])}` : "Cerrado"));
  }));
  // ¿abierto ahora?
  const hoy = negocio.horario[ahora.dia];
  const estadoLocal = $("[data-estado-local]");
  if (hoy && ahora.minutos >= aMin(hoy[0]) && ahora.minutos < aMin(hoy[1])) {
    estadoLocal.textContent = `Abierto ahora · cerramos a las ${hora12(hoy[1])}`;
    estadoLocal.classList.add("abierto");
  } else {
    let texto = "Cerrado ahora";
    for (let i = 0; i < 8; i++) {
      const d = DIAS[(DIAS.indexOf(ahora.dia) + i) % 7], h = negocio.horario[d];
      if (!h || (i === 0 && ahora.minutos >= aMin(h[0]))) continue;
      texto = `Cerrado ahora · abrimos ${i === 0 ? "hoy" : i === 1 ? "mañana" : "el " + d} a las ${hora12(h[0])}`;
      break;
    }
    estadoLocal.textContent = texto;
  }

  const barrio = $("[data-barrio]"), nota = $("[data-barrio-nota]");
  $("[data-plano]").innerHTML = planoSVG(ahora.horas); // SVG propio
  nota.textContent = "El pin rojo es Filo";
  if (new URLSearchParams(location.search).has("sinwebgl")) return;
  const io = new IntersectionObserver(async (es) => {
    if (!es.some((e) => e.isIntersecting)) return;
    io.disconnect();
    try {
      const [THREE, { arrancar }] = await Promise.all([import("three"), import("./barrio.js")]);
      const r = arrancar(barrio, THREE, ahora.horas, {
        quieto: QUIETO,
        alTocarLocal: (cerca) => (nota.textContent = cerca ? `${negocio.nombre} · ${estadoLocal.textContent}` : "Toca el local para acercarte"),
      });
      if (!r) return;
      requestAnimationFrame(() => requestAnimationFrame(() => barrio.classList.add("listo")));
      nota.textContent = "Toca el local para acercarte";
    } catch { /* sin red o sin WebGL: queda el plano */ }
  }, { rootMargin: "600px 0px" });
  io.observe(barrio);
}

// =====================================================================
// SCROLL · franjas de poste, dock y logo del pie (un solo cuadro por scroll)
// =====================================================================
function desplazamiento() {
  const franjas = $$("[data-franja]");
  const secciones = $$("[data-seccion]");
  const dock = $("[data-dock]"), rollo = $("[data-dock-rollo]"), lista = $("[data-dock-lista]"), boton = $("[data-dock-boton]");
  const logo = $("[data-logo-pie]"), trazos = $$("path", logo), pie = $("#pie"), hero = $(".hero");
  trazos.forEach((p) => { const l = p.getTotalLength(); p.style.strokeDasharray = `${l} ${l}`; p.dataset.l = l; });

  rollo.replaceChildren(...secciones.map((s) => el("span", {}, s.dataset.seccion)));
  lista.replaceChildren(...secciones.map((s) => el("li", {}, el("a", { href: "#" + s.id, onclick: () => cerrarLista() }, s.dataset.seccion))));
  const cerrarLista = () => { lista.hidden = true; boton.setAttribute("aria-expanded", "false"); };
  boton.addEventListener("click", () => { const abrir = lista.hidden; lista.hidden = !abrir; boton.setAttribute("aria-expanded", String(abrir)); });
  document.addEventListener("click", (e) => { if (!dock.contains(e.target)) cerrarLista(); });

  let raf = 0, actual = -1;
  function cuadro() {
    raf = 0;
    const vh = innerHeight;
    for (const f of franjas) {
      const top = f.getBoundingClientRect().top;
      if (top > vh + 50 || top < -300) { f.style.setProperty("--w", top > vh ? "0px" : "64px"); f.style.setProperty("--r", "0px"); continue; }
      // la última franja no alcanza a subir tanto: se escala para que termine al llegar al fondo
      const topAlFondo = top - (document.documentElement.scrollHeight - vh - scrollY);
      const alcance = Math.min(vh * 0.72, Math.max(40, vh - topAlFondo));
      const p = suave(limitar((vh - top) / alcance));
      const r = 9 * Math.sin(Math.PI * p);
      f.style.setProperty("--w", `${(p * (64 - r)).toFixed(2)}px`);
      f.style.setProperty("--r", `${r.toFixed(2)}px`);
      if (!QUIETO) f.style.setProperty("--x", `${((scrollY * 0.45) % 64).toFixed(1)}px`); // las franjas avanzan como el poste
    }
    let i = 0;
    secciones.forEach((s, k) => { if (s.getBoundingClientRect().top <= vh * 0.45) i = k; });
    if (i !== actual) {
      actual = i;
      rollo.style.transform = `translateY(-${i * 1.5}em)`;
      $$("a", lista).forEach((a, k) => a.setAttribute("aria-current", String(k === i)));
    }
    const chatAbierto = !$("[data-chat]").hidden;
    dock.classList.toggle("visible", hero.getBoundingClientRect().bottom < vh * 0.4 && !(chatAbierto && innerWidth < 900));
    // logo del pie: cada letra se traza con el scroll
    const rp = pie.getBoundingClientRect();
    const pl = QUIETO ? 1 : limitar((vh - rp.top) / (Math.min(rp.height, vh) * 0.85));
    trazos.forEach((p, k) => { const v = limitar(pl * 1.6 - k * 0.15); p.style.strokeDashoffset = (p.dataset.l * (1 - v)).toFixed(1); });
  }
  const pedir = () => { if (!raf) raf = requestAnimationFrame(cuadro); };
  addEventListener("scroll", pedir, { passive: true });
  addEventListener("resize", pedir);
  desplazamiento.pedir = pedir;
  cuadro();
}

// =====================================================================
// CHAT con Nico (POST /api/chat; misma sesión que la página anterior)
// =====================================================================
const chat = { sesion: sessionStorage.getItem("sesionNico"), ocupado: false, iniciado: false };

function conNegritas(texto) {
  return texto.split(/(\*[^*\n]+\*)/g).map((t) => (/^\*[^*\n]+\*$/.test(t) ? el("b", {}, t.slice(1, -1)) : t));
}
function agregar(quien, texto) {
  const caja = $("[data-mensajes]");
  const m = el("div", { class: `msg ${quien}` }, quien === "bot" ? conNegritas(texto) : texto);
  caja.append(m); caja.scrollTop = caja.scrollHeight;
  return m;
}
function tarjetaCita(c) {
  return el("div", { class: "cita" }, el("div", { class: "ok" }, "Cita confirmada"), el("div", { class: "codigo" }, c.codigo),
    el("dl", {}, el("dt", {}, "Cuándo"), el("dd", {}, `${c.fecha}, ${c.hora}`), el("dt", {}, "Servicio"), el("dd", {}, `${c.servicio} · ${pesos(c.precio)}`),
      el("dt", {}, "Barbero"), el("dd", {}, c.barbero), el("dt", {}, "A nombre de"), el("dd", {}, c.cliente)));
}
function abrirChat(prellenado) {
  const panel = $("[data-chat]"), entrada = $("[data-entrada]");
  panel.hidden = false;
  if (!chat.iniciado) {
    chat.iniciado = true;
    agregar("bot", "Hola, soy Nico, el asistente de Filo. Te ayudo a apartar tu cita o a resolver dudas. ¿Qué te quieres hacer y para cuándo?");
    if (estado.datos?.proveedor === "simulado") $("[data-chat-estado]").textContent = "Modo demo sin IA";
  }
  if (prellenado) entrada.value = prellenado;
  entrada.focus();
  entrada.setSelectionRange(entrada.value.length, entrada.value.length);
  desplazamiento.pedir?.();
}
function cerrarChat() { $("[data-chat]").hidden = true; desplazamiento.pedir?.(); }

async function enviar(texto) {
  texto = texto.trim();
  if (!texto || chat.ocupado) return;
  chat.ocupado = true;
  agregar("yo", texto);
  const escribiendo = agregar("bot", "Nico está escribiendo…");
  escribiendo.classList.add("escribiendo");
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sesion: chat.sesion, mensaje: texto }) });
    const j = await r.json();
    escribiendo.remove();
    if (j.sesion) { chat.sesion = j.sesion; sessionStorage.setItem("sesionNico", j.sesion); }
    agregar("bot", j.respuesta ?? j.error ?? "Algo salió mal. Intenta de nuevo.");
    for (const c of j.citas ?? []) $("[data-mensajes]").append(tarjetaCita(c));
    if (r.status >= 500) $("[data-chat-falla]").hidden = false;
    $("[data-mensajes]").scrollTop = $("[data-mensajes]").scrollHeight;
  } catch {
    escribiendo.remove();
    agregar("bot", "No me pude conectar. Si quieres, sigue por WhatsApp y te respondemos allá.");
    $("[data-chat-falla]").hidden = false;
  } finally {
    chat.ocupado = false;
  }
}

function prepararChat() {
  $$("[data-abrir-chat]").forEach((b) => b.addEventListener("click", () => abrirChat()));
  $("[data-cerrar-chat]").addEventListener("click", cerrarChat);
  const entrada = $("[data-entrada]");
  $("[data-chat-form]").addEventListener("submit", (e) => { e.preventDefault(); const t = entrada.value; entrada.value = ""; enviar(t); });
  entrada.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("[data-chat-form]").requestSubmit(); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("[data-chat]").hidden) cerrarChat(); });
}

// =====================================================================
// Arranque
// =====================================================================
(async () => {
  const hero = inicio();
  prepararChat();
  desplazamiento();
  ponerWhatsApp();
  try {
    const r = await fetch("/api/negocio");
    if (!r.ok) throw new Error();
    estado.datos = await r.json();
  } catch {
    // sin servidor: la página queda con lo básico y el WhatsApp
    $("[data-linea]").replaceChildren(el("p", { class: "linea-vacia" }, "La agenda no respondió."));
    $("[data-agenda-falla]").hidden = false;
    return;
  }
  ponerWhatsApp();
  const desde = Math.min(...estado.datos.servicios.map((s) => s.precio));
  $("[data-desde]").textContent = pesos(desde);
  hero.copiarTexto();
  servicios();
  barberos();
  agenda();
  visitanos();
  desplazamiento.pedir();
})();
