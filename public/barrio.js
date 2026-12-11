// =====================================================================
// barrio.js · La manzana de Filo en Laureles, en miniatura isométrica.
// - planoSVG(hora): plan B dibujado con los MISMOS datos (sale al instante,
//   sirve sin WebGL y mientras baja Three.js).
// - arrancar(contenedor, THREE, hora): la maqueta 3D liviana. Recibe THREE
//   desde afuera para que Three.js solo se descargue al acercarse.
// Las cuadras son geometría propia, en unidades de 1 = ~8 m.
// =====================================================================

const ANCHO = 12, FONDO = 10;
// Calles: la calle (a lo largo de x) y la carrera (a lo largo de z)
const CALLE = { z: 5, d: 1.4 }, CARRERA = { x: 6, w: 1.4 };
const EDIFICIOS = [
  { x: 0.3, z: 0.3, w: 2.6, d: 2.4, h: 2.6, c: "#d9cbb3" },
  { x: 3.1, z: 0.3, w: 2.6, d: 2.4, h: 3.4, c: "#c7b399" },
  { x: 0.3, z: 2.9, w: 2.6, d: 1.8, h: 1.9, c: "#e3d6c0" },
  { x: 3.1, z: 2.9, w: 2.6, d: 1.8, h: 1.35, c: "#f1ebe0", local: true },
  { x: 7.7, z: 0.3, w: 2.0, d: 4.4, h: 2.2, c: "#cdbfa8" },
  { x: 9.9, z: 0.3, w: 1.8, d: 2.1, h: 4.0, c: "#b9c3cc" },
  { x: 9.9, z: 2.6, w: 1.8, d: 2.1, h: 2.8, c: "#d6c6ad" },
  { x: 7.7, z: 6.7, w: 4.0, d: 1.6, h: 2.0, c: "#d2c3aa" },
  { x: 7.7, z: 8.5, w: 1.9, d: 1.3, h: 3.2, c: "#c3b39b" },
  { x: 9.8, z: 8.5, w: 1.9, d: 1.3, h: 1.6, c: "#e0d3bd" },
];
const PARQUE = { x: 0.3, z: 6.7, w: 5.4, d: 3.0 };
const ARBOLES = [
  { x: 1.2, z: 7.5, c: "#7f9a6e" }, { x: 2.6, z: 8.8, c: "#8e6bb0" }, { x: 4.2, z: 7.4, c: "#7f9a6e" },
  { x: 5.0, z: 9.0, c: "#d9b13b" }, { x: 7.0, z: 0.8, c: "#7f9a6e" }, { x: 7.0, z: 3.6, c: "#8e6bb0" },
];
const LOCAL = EDIFICIOS.find((e) => e.local);
export const ESQUINA_LOCAL = { x: LOCAL.x + LOCAL.w, z: LOCAL.z + LOCAL.d };

// Luz según la hora (0-24) de Medellín: 0 = noche cerrada, 1 = pleno día
export function cuantoDia(hora) {
  if (hora < 5.5 || hora > 19) return 0;
  if (hora < 7) return (hora - 5.5) / 1.5;
  if (hora > 17.5) return 1 - (hora - 17.5) / 1.5;
  return 1;
}

// ---------- Plan B en SVG ----------
export function planoSVG(hora) {
  const S = 30, C = Math.cos(Math.PI / 6), N = Math.sin(Math.PI / 6);
  const p = (x, y, z) => [((x - z) * C * S + FONDO * C * S + 20).toFixed(1), ((x + z) * N * S - y * S + 150).toFixed(1)].join(",");
  const poli = (pts, color, extra = "") => `<polygon points="${pts.map((q) => p(...q)).join(" ")}" fill="${color}" ${extra}/>`;
  const piso = (x, z, w, d, color) => poli([[x, 0, z], [x + w, 0, z], [x + w, 0, z + d], [x, 0, z + d]], color);
  const dia = cuantoDia(hora);
  const noche = dia < 0.35;
  const caja = (e) => {
    const { x, z, w, d, h } = e;
    let s = poli([[x, h, z], [x + w, h, z], [x + w, h, z + d], [x, h, z + d]], e.c);
    s += poli([[x, 0, z + d], [x + w, 0, z + d], [x + w, h, z + d], [x, h, z + d]], e.c, 'style="filter:brightness(.86)"');
    s += poli([[x + w, 0, z], [x + w, 0, z + d], [x + w, h, z + d], [x + w, h, z]], e.c, 'style="filter:brightness(.72)"');
    if (noche) { // ventanas prendidas
      for (let f = 0.5; f < h - 0.3; f += 0.8) for (let i = 0.35; i < w - 0.2; i += 0.7)
        s += poli([[x + i, f, z + d], [x + i + 0.32, f, z + d], [x + i + 0.32, f + 0.38, z + d], [x + i, f + 0.38, z + d]], "#ffcf8a");
    }
    if (e.local) {
      s += poli([[x, 1.0, z + d], [x + w, 1.0, z + d], [x + w, 0.8, z + d + 0.5], [x, 0.8, z + d + 0.5]], "#b8322a");
      const px = x + w + 0.15, pz = z + d + 0.15;
      s += `<line x1="${p(px, 0, pz).split(",")[0]}" y1="${p(px, 0, pz).split(",")[1]}" x2="${p(px, 1.5, pz).split(",")[0]}" y2="${p(px, 1.5, pz).split(",")[1]}" stroke="#b8322a" stroke-width="7" stroke-dasharray="5 4"/>`;
      const [mx, my] = p(x + w / 2, h + 1.4, z + d / 2).split(",").map(Number);
      s += `<g transform="translate(${mx} ${my})"><path d="M0 26 C-10 12 -15 6 -15 -2 A15 15 0 1 1 15 -2 C15 6 10 12 0 26 Z" fill="#b8322a"/><circle r="5.5" cy="-2" fill="#f4efe6"/></g>`;
    }
    return s;
  };
  const arbol = (a) => {
    const [x, y] = p(a.x, 0, a.z).split(",").map(Number);
    return `<rect x="${x - 2}" y="${y - 16}" width="4" height="16" fill="#6b5240"/><circle cx="${x}" cy="${y - 24}" r="13" fill="${a.c}"/>`;
  };
  const orden = [...EDIFICIOS].sort((a, b) => (a.x + a.z + a.w + a.d) - (b.x + b.z + b.w + b.d));
  const fondo = noche ? "#1d2c3c" : dia < 1 ? "#e3d3bd" : "#e8e0d1";
  return `<svg viewBox="0 0 680 520" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano de la manzana: el local está en la esquina de la calle con la carrera, marcado con un pin rojo">
    <rect width="680" height="520" fill="${fondo}"/>
    ${piso(0, 0, ANCHO, FONDO, noche ? "#cbbfab" : "#ddd3c2")}
    ${piso(0, CALLE.z, ANCHO, CALLE.d, "#3a4656")}${piso(CARRERA.x, 0, CARRERA.w, FONDO, "#3a4656")}
    ${piso(PARQUE.x, PARQUE.z, PARQUE.w, PARQUE.d, "#a9b88f")}
    ${ARBOLES.map(arbol).join("")}${orden.map(caja).join("")}
  </svg>`;
}

// ---------- Maqueta 3D ----------
export function arrancar(cont, THREE, hora, { quieto = false, alTocarLocal } = {}) {
  const lienzo = document.createElement("canvas");
  lienzo.setAttribute("aria-hidden", "true");
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true, alpha: false }); }
  catch { return null; }
  cont.append(lienzo);
  const movil = matchMedia("(max-width: 900px)").matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, movil ? 1.5 : 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;

  const dia = cuantoDia(hora);
  const escena = new THREE.Scene();
  const cielo = new THREE.Color("#1b2a3a").lerp(new THREE.Color("#e8e0d1"), dia);
  if (dia > 0 && dia < 1) cielo.lerp(new THREE.Color("#e9c9a4"), 0.35);
  escena.background = cielo;

  // Cámara isométrica ortográfica
  const centro = new THREE.Vector3(ANCHO / 2, 0, FONDO / 2);
  const camara = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const dir = new THREE.Vector3(1, 1.15, 1).normalize();
  const objetivo = centro.clone(), mira = centro.clone();
  let zoomMeta = 1, zoom = 1;
  camara.position.copy(centro).addScaledVector(dir, 40);
  camara.lookAt(centro);

  // Luces
  const hemi = new THREE.HemisphereLight(new THREE.Color("#dfe7f1").lerp(new THREE.Color("#ffffff"), dia), "#8a7a66", 0.45 + dia * 0.9);
  escena.add(hemi);
  const sol = new THREE.DirectionalLight(dia < 1 ? "#ffd2a1" : "#fff6e6", 0.15 + dia * 2.1);
  const angulo = ((Math.min(18, Math.max(6, hora)) - 6) / 12) * Math.PI;
  sol.position.set(centro.x + Math.cos(angulo) * 14, 6 + Math.sin(angulo) * 14, centro.z - 8);
  sol.target.position.copy(centro);
  sol.castShadow = true;
  sol.shadow.mapSize.set(1024, 1024);
  Object.assign(sol.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 60 });
  sol.shadow.bias = -0.0008;
  escena.add(sol, sol.target);

  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...extra });
  const caja = (w, h, d, material, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; escena.add(m); return m;
  };

  // Piso, calles, andenes, parque
  caja(ANCHO, 0.2, FONDO, mat("#ddd3c2"), ANCHO / 2, -0.1, FONDO / 2).castShadow = false;
  const asfalto = mat("#3a4656");
  caja(ANCHO, 0.04, CALLE.d, asfalto, ANCHO / 2, 0.02, CALLE.z + CALLE.d / 2).castShadow = false;
  caja(CARRERA.w, 0.045, FONDO, asfalto, CARRERA.x + CARRERA.w / 2, 0.022, FONDO / 2).castShadow = false;
  const raya = mat("#f4efe6");
  for (let i = 0; i < 5; i++) caja(0.12, 0.05, 0.9, raya, CARRERA.x - 0.25 - i * 0.24 + 0.9, 0.03, CALLE.z + 0.7).castShadow = false; // cebra
  caja(PARQUE.w, 0.08, PARQUE.d, mat("#a9b88f"), PARQUE.x + PARQUE.w / 2, 0.04, PARQUE.z + PARQUE.d / 2).castShadow = false;

  // Ventanas: un material compartido que se prende de noche
  const vidrio = mat("#8fa3b8", { emissive: new THREE.Color("#ffcf8a"), emissiveIntensity: dia < 0.35 ? 1.3 : dia < 1 ? 0.5 : 0, roughness: 0.35 });
  const geoVentana = new THREE.PlaneGeometry(0.34, 0.4);
  for (const e of EDIFICIOS) {
    const cuerpo = caja(e.w, e.h, e.d, mat(e.c), e.x + e.w / 2, e.h / 2, e.z + e.d / 2);
    if (e.local) cuerpo.userData.local = true;
    for (let f = 0.55; f < e.h - 0.25; f += 0.8) {
      if (e.local && f < 1.2) continue;
      for (let i = 0.4; i < e.w - 0.2; i += 0.7) { const v = new THREE.Mesh(geoVentana, vidrio); v.position.set(e.x + i, f, e.z + e.d + 0.011); escena.add(v); }
      for (let i = 0.4; i < e.d - 0.2; i += 0.7) { const v = new THREE.Mesh(geoVentana, vidrio); v.rotation.y = Math.PI / 2; v.position.set(e.x + e.w + 0.011, f, e.z + i); escena.add(v); }
    }
  }

  // El local: vitrina, toldo rojo, letrero, poste que gira y pin
  const L = LOCAL;
  const vitrina = new THREE.Mesh(new THREE.PlaneGeometry(L.w - 0.5, 0.8), mat("#9fb2c6", { emissive: new THREE.Color("#ffcf8a"), emissiveIntensity: 0.25 + (1 - dia) * 0.9, roughness: 0.3 }));
  vitrina.position.set(L.x + L.w / 2, 0.5, L.z + L.d + 0.012); escena.add(vitrina);
  const toldo = caja(L.w - 0.2, 0.06, 0.6, mat("#b8322a"), L.x + L.w / 2, 1.05, L.z + L.d + 0.28);
  toldo.rotation.x = 0.28;
  const letrero = document.createElement("canvas"); letrero.width = 256; letrero.height = 64;
  const g = letrero.getContext("2d"); g.fillStyle = "#13202e"; g.fillRect(0, 0, 256, 64);
  g.fillStyle = "#f4efe6"; g.font = "800 44px Archivo, Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("FILO", 128, 34);
  const cartel = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(letrero) }));
  cartel.position.set(L.x + L.w / 2, 1.3 + 0.02, L.z + L.d + 0.013); escena.add(cartel);

  const tiras = document.createElement("canvas"); tiras.width = 64; tiras.height = 128;
  const t = tiras.getContext("2d"); t.fillStyle = "#f4efe6"; t.fillRect(0, 0, 64, 128);
  t.lineWidth = 14;
  [["#b8322a", 0], ["#22364d", 32], ["#b8322a", 64], ["#22364d", 96], ["#b8322a", 128]].forEach(([c, y]) => { t.strokeStyle = c; t.beginPath(); t.moveTo(-10, y + 20); t.lineTo(74, y - 20); t.stroke(); });
  const texPoste = new THREE.CanvasTexture(tiras); texPoste.wrapS = texPoste.wrapT = THREE.RepeatWrapping; texPoste.repeat.set(1, 2);
  const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.8, 20), new THREE.MeshStandardMaterial({ map: texPoste, roughness: 0.5 }));
  poste.position.set(L.x + L.w + 0.14, 0.75, L.z + L.d + 0.14); poste.castShadow = true; escena.add(poste);

  const pin = new THREE.Group();
  const rojo = new THREE.MeshStandardMaterial({ color: "#b8322a", roughness: 0.5, emissive: new THREE.Color("#b8322a"), emissiveIntensity: 0.15 });
  const punta = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 18), rojo); punta.rotation.x = Math.PI; punta.position.y = -0.2;
  const bola = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 14), rojo); bola.position.y = 0.15;
  const ojo = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), new THREE.MeshBasicMaterial({ color: "#f4efe6" })); ojo.position.set(0.18, 0.17, 0.18);
  pin.add(punta, bola, ojo); pin.position.set(L.x + L.w / 2, L.h + 1.0, L.z + L.d / 2); escena.add(pin);

  // Árboles (icosaedros facetados)
  for (const a of ARBOLES) {
    caja(0.12, 0.6, 0.12, mat("#6b5240"), a.x, 0.3, a.z);
    const copa = new THREE.Mesh(new THREE.IcosahedronGeometry(0.48, 0), mat(a.c, { flatShading: true }));
    copa.position.set(a.x, 0.95, a.z); copa.castShadow = true; escena.add(copa);
  }

  // Faroles de noche y la luz de la vitrina
  if (dia < 0.6) {
    const luzLocal = new THREE.PointLight("#ffcf8a", 3 * (1 - dia), 4, 1.6);
    luzLocal.position.set(L.x + L.w / 2, 0.8, L.z + L.d + 0.8); escena.add(luzLocal);
    for (const [x, z] of [[2, 4.85], [9, 4.85], [5.85, 8], [7.55, 2]]) {
      caja(0.05, 1.1, 0.05, mat("#22364d"), x, 0.55, z).castShadow = false;
      const foco = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: "#ffcf8a" }));
      foco.position.set(x, 1.12, z); escena.add(foco);
    }
  }

  // Dos carros por la calle, en sentidos contrarios
  const carros = [["#22364d", 1, CALLE.z + 1.05], ["#b8322a", -1, CALLE.z + 0.35]].map(([color, sentido, z], i) => {
    const grupo = new THREE.Group();
    const cuerpoC = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.36), mat(color, { roughness: 0.5 })); cuerpoC.position.y = 0.17; cuerpoC.castShadow = true;
    const cabina = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.32), mat("#c3d1e1", { roughness: 0.3 })); cabina.position.set(-0.04, 0.35, 0);
    grupo.add(cuerpoC, cabina); grupo.position.set(i * 5, 0, z); escena.add(grupo);
    return { grupo, sentido, velocidad: 1.1 + i * 0.25 };
  });

  // Tamaño y encuadre
  const VISTA = movil ? 8.2 : 10.5; // unidades visibles a lo alto
  function medir() {
    const w = cont.clientWidth, h = cont.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const a = w / h;
    Object.assign(camara, { left: -VISTA * a / 2, right: VISTA * a / 2, top: VISTA / 2, bottom: -VISTA / 2 });
    camara.updateProjectionMatrix();
    pedir();
  }
  if (movil) { objetivo.set(ESQUINA_LOCAL.x - 0.6, 0, ESQUINA_LOCAL.z - 0.4); mira.copy(objetivo); }

  // Tocar el local: la cámara se acerca y vuelve con suavidad
  const rayo = new THREE.Raycaster(), puntero = new THREE.Vector2();
  let cerca = false;
  function tocaLocal(ev) {
    const r = lienzo.getBoundingClientRect();
    puntero.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    rayo.setFromCamera(puntero, camara);
    return rayo.intersectObjects(escena.children, true).some((h) => h.object.userData.local || h.object.parent === pin || h.object === pin || h.object === poste || h.object === toldo || h.object === cartel || h.object === vitrina);
  }
  lienzo.addEventListener("pointermove", (ev) => { if (ev.pointerType === "mouse") lienzo.style.cursor = tocaLocal(ev) ? "pointer" : ""; });
  lienzo.addEventListener("click", (ev) => {
    const enLocal = tocaLocal(ev);
    cerca = enLocal ? !cerca : false;
    zoomMeta = cerca ? 1.75 : 1;
    if (cerca) objetivo.set(L.x + L.w / 2 + 0.6, 0.4, L.z + L.d / 2 + 0.6);
    else if (movil) objetivo.set(ESQUINA_LOCAL.x - 0.6, 0, ESQUINA_LOCAL.z - 0.4);
    else objetivo.copy(centro);
    if (enLocal) alTocarLocal?.(cerca);
    pedir();
  });

  // Dibujar solo mientras se ve
  let visible = false, raf = 0, previo = 0, reloj = 0;
  function pedir() { if (!raf && visible) raf = requestAnimationFrame(cuadro); }
  function cuadro(ts) {
    raf = 0;
    const dt = Math.min(0.05, previo ? (ts - previo) / 1000 : 0.016); previo = ts;
    reloj += dt;
    const k = 1 - Math.exp(-dt * 5);
    mira.lerp(objetivo, k);
    zoom += (zoomMeta - zoom) * (1 - Math.exp(-dt * 6));
    camara.zoom = zoom; camara.updateProjectionMatrix();
    camara.position.copy(mira).addScaledVector(dir, 40); camara.lookAt(mira);
    let moviendo = Math.abs(zoomMeta - zoom) > 0.002 || mira.distanceTo(objetivo) > 0.002;
    if (!quieto) {
      texPoste.offset.y = (texPoste.offset.y + dt * 0.35) % 1;
      pin.position.y = L.h + 1.0 + Math.sin(reloj * 2) * 0.08;
      for (const c of carros) {
        c.grupo.position.x += c.sentido * c.velocidad * dt;
        if (c.grupo.position.x > ANCHO + 1) c.grupo.position.x = -1;
        if (c.grupo.position.x < -1) c.grupo.position.x = ANCHO + 1;
        c.grupo.rotation.y = c.sentido > 0 ? 0 : Math.PI;
      }
      moviendo = true;
    }
    renderer.render(escena, camara);
    if (moviendo) pedir();
  }
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { previo = 0; pedir(); } });
  io.observe(cont);
  new ResizeObserver(medir).observe(cont);
  medir();
  return { lienzo };
}
