// =====================================================================
// ilustra.js · Ilustraciones de Filo dibujadas por código (SVG propio).
// cabeza(opciones): el cliente en la silla, siempre con el MISMO encuadre
//   (viewBox 0 0 400 480), así "antes" y "después" calzan cuadro a cuadro.
// barbero(id): Andrés, Camilo y Julián, con partes que reaccionan por CSS.
//
// Reglas de construcción (ver REVISION-PERSONAJES.md):
// · Un solo contorno de cara por personaje (media cara, lado derecho) y
//   todo lo demás sale de ahí: la cara, el cráneo (cara + cúpula del pelo)
//   y las siluetas de barba (la cara estirada hacia abajo). Cada SVG define
//   esas siluetas como clipPath y el pelo de los lados, las patillas, el
//   fade, la barba, las sombras y el rubor se pintan recortados por ellas.
//   Las capas se dibujan holgadas y el recorte pone el borde: el perfil es
//   el mismo en todos los estados.
// · Colores opacos (nada de fill-opacity sobre la piel; solo la sombra de barba y el degradado del fade son traslúcidos a propósito).
// · Simetría por construcción: se dibuja el lado izquierdo y se refleja.
// =====================================================================

export const TINTA = {
  piel: "#d6a07a", pielSombra: "#bd8562", pelo: "#211d1f", peloLuz: "#3a3438",
  noche: "#13202e", marino: "#22364d", hueso: "#f4efe6", rojo: "#b8322a", acero: "#4a6482",
};
const T = TINTA;
let n = 0; // prefijo único para ids (degradados y recortes) por cada dibujo

// ---------- Geometría compartida ----------
const ESPEJO = `transform="matrix(-1 0 0 1 400 0)"`; // refleja sobre el eje x = 200
const r2 = (v) => Math.round(v * 100) / 100;
const pt = ([x, y]) => `${r2(x)} ${r2(y)}`;
const espejo = ([x, y]) => [400 - x, y];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
// mezcla opaca de dos colores #rrggbb (a sobre b con proporción t)
// estilo de los lados del fade, elegible por la URL para comparar (?fade=franjas | forma | difuminado)
const FADE_ESTILO = (typeof location !== "undefined" && new URLSearchParams(location.search).get("fade")) || "difuminado";
function mezcla(a, b, t) {
  const c = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return "#" + [0, 1, 2].map((i) => Math.round(c(a, i) * t + c(b, i) * (1 - t)).toString(16).padStart(2, "0")).join("");
}
// parte una cúbica [p0,p1,p2,p3] en t (de Casteljau)
function partir([p0, p1, p2, p3], t) {
  const a = lerp(p0, p1, t), b = lerp(p1, p2, t), c = lerp(p2, p3, t), d = lerp(a, b, t), e = lerp(b, c, t), f = lerp(d, e, t);
  return [[p0, a, d, f], [f, e, c, p3]];
}
function puntoEn([p0, p1, p2, p3], t) {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
}
// path cerrado y simétrico a partir de la media silueta derecha (de arriba al centro de abajo)
function trazar(mitad) {
  let d = `M${pt(mitad[0][0])}`;
  for (const [, a, b, c] of mitad) d += ` C${pt(a)} ${pt(b)} ${pt(c)}`;
  for (const [p0, a, b] of [...mitad].reverse()) d += ` C${pt(espejo(b))} ${pt(espejo(a))} ${pt(espejo(p0))}`;
  return d + " Z";
}
const escalar = (mitad, cx, cy, sx, sy) => mitad.map((s) => s.map(([x, y]) => [cx + (x - cx) * sx, cy + (y - cy) * sy]));
// cráneo = la misma cara con la mitad de arriba estirada hacia arriba desde su punto más ancho (yAncho),
// hasta yTope: por debajo de yAncho es idéntico a la cara y por encima es convexo y sin quiebres.
function craneo([arriba, abajo], yAncho, yTope) {
  const k = (yAncho - yTope) / (yAncho - arriba[0][1]);
  return [escalar([arriba], 200, yAncho, 1, k)[0], abajo];
}

// --- Cliente ---
const CARA_MITAD = [[[200, 92], [262, 92], [282, 140], [282, 205]], [[282, 205], [282, 275], [255, 330], [200, 342]]];
const CARA = trazar(CARA_MITAD);
const CRANEO = trazar(craneo(CARA_MITAD, 205, 72));
// barba perfilada: la cara estirada 4,5 % hacia abajo desde y = 224 (5 u de volumen bajo la barbilla)
const BARBA_P = trazar(escalar(CARA_MITAD, 200, 224, 1, 1.045));
// barba desordenada: la cara estirada 6 % desde y = 240; los mechones van sobre ese borde
const BARBA_D_MITAD = escalar(CARA_MITAD, 200, 240, 1, 1.06);
const BARBA_D = trazar(BARBA_D_MITAD);
// capa: termina en curva (en celular se ve el final; en escritorio lo tapa el borde de la sección)
const CAPA = "M30 470 C48 404 116 372 200 370 C284 372 352 404 370 470 C320 479 80 479 30 470 Z";

// --- Barberos ---
const CARA_B_MITAD = [[[200, 92], [256, 92], [276, 132], [276, 184]], [[276, 184], [276, 246], [252, 296], [200, 306]]];
const CARA_B = trazar(CARA_B_MITAD);
const CRANEO_B = trazar(craneo(CARA_B_MITAD, 184, 64));

const TRAZO = 4.5, TRAZO_FINO = 3;

// ---------- Partes de la cabeza ----------
function capa(id, color) {
  // capa de barbero con rayas finas, recortadas por la propia capa
  const raya = mezcla(T.hueso, color, 0.13);
  const rayas = Array.from({ length: 9 }, (_, i) => {
    const x = 70 + i * 33;
    return `<path d="M${x - 6} 510 L${x + 25} 360" stroke="${raya}" stroke-width="3"/>`;
  }).join("");
  return `<path d="${CAPA}" fill="${color}"/><g clip-path="url(#${id}k)">${rayas}</g>`;
}

function cuello() {
  return `<path d="M168 300 L168 372 C185 382 215 382 232 372 L232 300 Z" fill="${T.pielSombra}"/>`;
}

function papel() {
  // cuello de papel: va encima del cuello y se ve tanto sobre hueso como sobre la capa
  return `<path d="M152 372 C170 388 230 388 248 372 L244 360 C226 372 174 372 156 360 Z" fill="#e3dccd" stroke="${mezcla(T.acero, "#e3dccd", 0.45)}" stroke-width="1.5" stroke-linejoin="round"/>`;
}

function orejas() {
  const o = `<ellipse cx="121" cy="232" rx="15" ry="25" fill="${T.piel}"/>
  <path d="M116 222 C124 228 124 238 117 244" stroke="${T.pielSombra}" stroke-width="${TRAZO_FINO}" fill="none" stroke-linecap="round"/>`;
  return `${o}<g ${ESPEJO}>${o}</g>`;
}

function nariz() {
  return `<path d="M200 238 C196 252 190 262 192 268 C196 273 205 273 209 268" stroke="${T.pielSombra}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
}

function ojos(tipo) {
  const l = `stroke="${T.noche}" stroke-width="${TRAZO}" fill="none" stroke-linecap="round"`;
  const par = (o) => `${o}<g ${ESPEJO}>${o}</g>`;
  if (tipo === "feliz") return par(`<path d="M150 230 Q165 216 180 230" ${l}/>`);
  if (tipo === "cerrados") return par(`<path d="M150 226 Q165 236 180 226" ${l}/>`);
  if (tipo === "grandes") {
    // el brillo va del mismo lado en los dos ojos (luz desde la derecha): no se refleja
    const o = (x) => `<ellipse cx="${x}" cy="228" rx="12" ry="13" fill="#fff"/><circle cx="${x + 2}" cy="230" r="7" fill="${T.noche}"/><circle cx="${x + 5}" cy="226" r="2.4" fill="#fff"/>`;
    return o(165) + o(235);
  }
  // aburrido: párpado a media asta; el párpado tapa todo hasta la línea
  return par(`<ellipse cx="165" cy="230" rx="13" ry="9" fill="#fff"/><circle cx="165" cy="233" r="6" fill="${T.noche}"/>
    <path d="M149 228 L149 218 L181 218 L181 228 Z" fill="${T.piel}"/>
    <path d="M150 228 L180 228" stroke="${T.noche}" stroke-width="4" stroke-linecap="round"/>`);
}

function cejas(tipo) {
  if (tipo === "pobladas") {
    // gruesas, desordenadas y casi juntas (lado izquierdo; el derecho es su reflejo)
    const pelos = Array.from({ length: 9 }, (_, i) => {
      const x = 148 + i * 4.2, y = 204 + i * 0.6;
      return `<path d="M${r2(x)} ${r2(y + 6)} l3 ${-9 - (i % 3) * 2}" stroke="${T.pelo}" stroke-width="3.4" stroke-linecap="round"/>`;
    }).join("");
    const lado = `<path d="M144 210 C156 200 174 200 190 208" stroke="${T.pelo}" stroke-width="9" fill="none" stroke-linecap="round"/>${pelos}`;
    return `${lado}<g ${ESPEJO}>${lado}</g><path d="M190 208 L210 208" stroke="${T.pelo}" stroke-width="3" stroke-linecap="round"/>`;
  }
  if (tipo === "arriba") {
    const c = `<path d="M146 200 Q164 186 184 196" stroke="${T.pelo}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
    return `${c}<g ${ESPEJO}>${c}</g>`;
  }
  // limpias: perfiladas con navaja
  const c = `<path d="M146 208 Q163 196 184 203 L183 208 Q164 203 147 212 Z" fill="${T.pelo}"/>`;
  return `${c}<g ${ESPEJO}>${c}</g>`;
}

function boca(tipo) {
  if (tipo === "sonrisa") {
    return `<path d="M170 290 Q200 322 230 290 Q200 300 170 290 Z" fill="${T.noche}"/><path d="M177 293 Q200 300 223 293 L221 298 Q200 304 179 298 Z" fill="#fff"/>`;
  }
  if (tipo === "calma") return `<path d="M184 296 Q200 304 216 296" stroke="${T.noche}" stroke-width="${TRAZO}" fill="none" stroke-linecap="round"/>`;
  return `<path d="M182 302 Q200 294 218 302" stroke="${T.noche}" stroke-width="${TRAZO}" fill="none" stroke-linecap="round"/>`;
}

// rubor y sombra de mejilla: van dentro del recorte de la cara y antes de la barba
function rubor() {
  const r = `<ellipse cx="148" cy="262" rx="16" ry="9" fill="${mezcla(T.rojo, T.piel, 0.16)}"/>`;
  return `${r}<g ${ESPEJO}>${r}</g>`;
}
function sombraMejilla() {
  const s = `<path d="M130 250 C140 300 170 330 200 336" stroke="${mezcla(T.pielSombra, T.piel, 0.5)}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
  return `${s}<g ${ESPEJO}>${s}</g>`;
}

// Pelo. Devuelve { lados, arriba }:
//   lados  → patillas y fade, recortados por el CRÁNEO (bajo y = 205 es exactamente la cara)
//   arriba → la masa del pelo, recortada por el mismo CRÁNEO
function pelo(tipo, id, conBarba) {
  if (tipo === "desordenado") {
    // nube de mechones que se salen de la cabeza (a propósito) + flequillo caído + patillas largas que bajan a la barba
    const bolas = [[118, 196, 30], [124, 150, 36], [146, 112, 40], [182, 88, 42], [222, 86, 42], [258, 108, 40], [280, 146, 36], [284, 192, 30],
      [104, 176, 22], [296, 172, 22], [160, 78, 26], [240, 74, 28], [200, 70, 30], [200, 124, 30]];
    const c = bolas.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${T.pelo}"/>`).join("");
    const mechones = [
      "M150 150 C158 178 150 196 140 206", "M176 146 C182 172 176 188 170 198", "M206 146 C208 170 218 186 228 192",
      "M232 148 C246 166 252 180 262 186", "M96 160 C82 150 80 136 86 124", "M304 160 C318 148 318 134 312 122",
      "M170 58 C164 44 170 34 180 30", "M226 56 C236 42 248 40 256 44", "M120 120 C104 108 102 92 108 82", "M286 118 C300 104 302 90 296 80",
    ].map((d) => `<path d="${d}" stroke="${T.pelo}" stroke-width="9" fill="none" stroke-linecap="round"/>`).join("");
    const brillos = ["M160 100 C172 92 186 90 196 92", "M222 96 C236 96 248 102 256 112", "M130 140 C134 128 140 120 148 116"]
      .map((d) => `<path d="${d}" stroke="${T.peloLuz}" stroke-width="5" fill="none" stroke-linecap="round"/>`).join("");
    const patilla = `<path d="M96 190 L136 190 C134 232 136 268 148 304 L96 304 Z" fill="${T.pelo}"/>`;
    return {
      lados: `${patilla}<g ${ESPEJO}>${patilla}</g>`,
      arriba: `${c}<path d="M128 150 C150 116 250 112 272 150 C262 168 246 172 232 168 C224 184 204 184 196 172 C184 186 160 186 152 172 C140 178 130 170 128 150 Z" fill="${T.pelo}"/>${mechones}${brillos}`,
      libre: true, // la nube no se recorta: el desorden se sale de la cabeza a propósito
    };
  }
  if (tipo === "fade") {
    // arriba texturizado, línea frontal recta (line up) y lados que se desvanecen hacia la piel
    const textura = Array.from({ length: 11 }, (_, i) => {
      const x = 140 + i * 12;
      return `<path d="M${x} ${104 + Math.abs(5 - i) * 3} l6 -10" stroke="${T.peloLuz}" stroke-width="4" stroke-linecap="round"/>`;
    }).join("");
    // banda lateral: el recorte de la cara pone el borde de afuera; se apaga hacia abajo (degradado) y hacia
    // adentro (máscara), sin ningún borde recto. Arranca opaca justo donde termina el pelo de arriba (y = 150).
    // Tres estilos para comparar (?fade=franjas | forma | difuminado). Por defecto: difuminado (elegido por el usuario).
    let banda, patilla;
    if (FADE_ESTILO === "franjas") {
      // franjas de tono escalonadas: cada una un color sólido entre pelo y piel; el borde interior
      // retrocede un poco en cada escalón (como las guardas de la máquina: 3, 2, 1, 0)
      // franjas horizontales de tono escalonado dentro de UNA forma limpia: todas comparten el mismo borde
      // interior recto e inclinado (de x 152 arriba a x 138 abajo), así no queda escalera ni efecto pixelado
      const xi = (y) => 152 - ((y - 128) / (226 - 128)) * 14;
      const pasos = [[128, 172, 0.8], [172, 190, 0.6], [190, 208, 0.4], [208, 226, 0.2]];
      banda = pasos.map(([y0, y1, f]) => `<path d="M96 ${y0} L${xi(y0).toFixed(1)} ${y0} L${xi(y1 + 0.6).toFixed(1)} ${y1 + 0.6} L96 ${y1 + 0.6} Z" fill="${mezcla(T.pelo, T.piel, f)}"/>`).join("");
      // con barba, la patilla baja desde el último escalón y se une a la barba (más angosta que las franjas)
      patilla = conBarba ? `<path d="M96 226 L128 226 L131 246 L96 246 Z" fill="${T.pelo}"/>` : "";
    } else if (FADE_ESTILO === "forma") {
      // el mismo degradado pero dentro de una forma geométrica nítida (trapecio con el borde interior recto y
      // la esquina de abajo cortada en diagonal): el desvanecido va solo de arriba abajo, sin bordes borrosos
      banda = `<path d="M96 128 L152 128 L150 206 L134 236 L96 236 Z" fill="url(#${id}fv)"/>`;
      patilla = conBarba ? `<path d="M96 200 L133 200 L133 246 L96 246 Z" fill="url(#${id}fp)"/>` : "";
    } else {
      banda = `<path d="M96 128 L154 128 C150 180 148 210 148 240 L96 240 Z" fill="url(#${id}fv)" mask="url(#${id}fm)"/>`;
      // con barba, la patilla vuelve a oscurecerse hasta unirse con la barba (borde interior = el de la barba)
      patilla = conBarba ? `<path d="M96 196 L133 196 L133 246 L96 246 Z" fill="url(#${id}fp)"/>` : "";
    }
    return {
      defs: `<linearGradient id="${id}fv" gradientUnits="userSpaceOnUse" x1="0" y1="150" x2="0" y2="236">
          <stop offset="0" stop-color="${T.pelo}"/><stop offset=".5" stop-color="${T.pelo}" stop-opacity=".4"/><stop offset="1" stop-color="${T.pelo}" stop-opacity="0"/></linearGradient>
        <linearGradient id="${id}fp" gradientUnits="userSpaceOnUse" x1="0" y1="202" x2="0" y2="228">
          <stop offset="0" stop-color="${T.pelo}" stop-opacity="0"/><stop offset="1" stop-color="${T.pelo}"/></linearGradient>
        <linearGradient id="${id}fh" gradientUnits="userSpaceOnUse" x1="118" y1="0" x2="152" y2="0">
          <stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
        <mask id="${id}fm" maskUnits="userSpaceOnUse" x="80" y="120" width="90" height="140"><rect x="80" y="120" width="90" height="140" fill="url(#${id}fh)"/></mask>`,
      lados: `${banda}${patilla}<g ${ESPEJO}>${banda}${patilla}</g>`,
      arriba: `<path d="M80 150 L138 150 C148 142 162 138 176 138 L224 138 C238 138 252 142 262 150 L320 150 L320 40 L80 40 Z" fill="${T.pelo}"/>${textura}`,
    };
  }
  if (tipo === "clasico") {
    // raya al lado, arriba con volumen peinado, lados cortos parejos con patillas del mismo pelo
    return {
      lados: "",
      arriba: `<path d="M80 232 L131 232 L131 204 C131 174 140 152 160 142 C186 132 218 130 246 136 C258 140 268 150 272 164 L269 204 L269 232 L320 232 L320 40 L80 40 Z" fill="${T.pelo}"/>
      <path d="M168 86 C176 104 180 118 176 130" stroke="${mezcla(T.hueso, T.pelo, 0.55)}" stroke-width="${TRAZO_FINO}" fill="none" stroke-linecap="round"/>
      <path d="M196 84 C230 84 262 100 270 130" stroke="${T.peloLuz}" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M190 96 C222 98 248 112 258 136" stroke="${T.peloLuz}" stroke-width="4" fill="none" stroke-linecap="round"/>`,
    };
  }
  if (tipo === "nino") {
    return {
      lados: "",
      arriba: `<path d="M80 204 L119 204 C124 184 134 172 146 174 L158 160 L170 176 L184 158 L200 176 L216 158 L230 176 L242 160 L254 174 C266 172 276 184 281 204 L320 204 L320 40 L80 40 Z" fill="${T.pelo}"/>
      <path d="M160 96 C178 86 206 84 226 90" stroke="${T.peloLuz}" stroke-width="5" fill="none" stroke-linecap="round"/>`,
    };
  }
  // "crecido": pelo normal un poco largo, sin desastre (para servicios que no tocan el pelo)
  return {
    lados: "",
    arriba: `<path d="M80 212 L118 212 C122 184 136 164 152 156 C172 166 196 162 214 150 C226 160 244 168 258 160 C270 166 278 184 282 212 L320 212 L320 40 L80 40 Z" fill="${T.pelo}"/>
    <path d="M150 100 C168 88 200 84 230 92" stroke="${T.peloLuz}" stroke-width="5" fill="none" stroke-linecap="round"/>`,
  };
}

// Barba. Devuelve { cara, propia }:
//   cara   → lo que va dentro del recorte de la CARA (sombra de barba)
//   propia → cuerpo recortado por su silueta derivada + bigote (encima de la piel)
function barba(tipo, id) {
  if (tipo === "desordenada") {
    // mechones sobre el borde real de la barba, solo por debajo de la oreja (y >= 262), lado izquierdo reflejado
    const abajo = BARBA_D_MITAD[1].map(espejo);
    const izq = [];
    for (let k = 0; k <= 10; k++) {
      const t = 0.12 + k * 0.086; // del pómulo bajo a la barbilla
      const [x, y] = puntoEn(abajo, t);
      if (y < 262) continue;
      izq.push([x + 2, y - 1, 5 + (k % 3)]);
    }
    const lado = izq.filter(([x]) => x < 196).map(([x, y, r]) => `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r}" fill="${T.pelo}"/>`).join("");
    return {
      cara: "",
      propia: `<path clip-path="url(#${id}d)" d="M90 236 L132 236 C134 270 146 296 164 312 C180 302 220 302 236 312 C254 296 266 270 268 236 L310 236 L310 400 L90 400 Z" fill="${T.pelo}"/>
      ${lado}<g ${ESPEJO}>${lado}</g><circle cx="200" cy="${r2(puntoEn(abajo, 1)[1] - 1)}" r="6" fill="${T.pelo}"/>
      <path d="M166 284 C176 272 192 274 200 280 C208 274 224 272 234 284 C226 290 214 290 200 286 C186 290 174 290 166 284 Z" fill="${T.pelo}"/>
      <path d="M170 286 l-6 10 M182 288 l-3 11 M218 288 l3 11 M230 286 l6 10" stroke="${T.pelo}" stroke-width="3.4" stroke-linecap="round"/>`,
    };
  }
  if (tipo === "perfilada") {
    // borde exterior = la cara (estirada 4,5 % bajo la barbilla); borde interior perfilado a navaja
    return {
      cara: "",
      propia: `<path clip-path="url(#${id}b)" d="M90 226 L134 226 C136 270 150 298 170 310 C184 300 216 300 230 310 C250 298 264 270 266 226 L310 226 L310 400 L90 400 Z" fill="${T.pelo}"/>
      <path d="M170 284 C180 274 192 276 200 281 C208 276 220 274 230 284 C220 288 210 287 200 284 C190 287 180 288 170 284 Z" fill="${T.pelo}"/>`,
    };
  }
  if (tipo === "sombra") {
    return {
      cara: `<path d="M128 240 C130 296 156 338 200 344 C244 338 270 296 272 240 C264 280 246 306 222 316 C210 312 190 312 178 316 C154 306 136 280 128 240 Z" fill="${T.pelo}" fill-opacity=".16"/>`,
      propia: "",
    };
  }
  return { cara: "", propia: "" };
}

function toalla() {
  // toalla caliente enrollada al cuello, cara recién afeitada y vapor que sale de la toalla a los lados
  const vapor = (x, y, alto, i) => `<path class="vapor" style="--i:${i}" d="M${x} ${y} C${x - 10} ${y - alto / 6} ${x + 10} ${y - alto / 3} ${x} ${y - alto / 2} C${x - 10} ${y - 2 * alto / 3} ${x + 10} ${y - 5 * alto / 6} ${x} ${y - alto}" stroke="${T.acero}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
  // lado izquierdo; el derecho es el reflejo (las ondas quedan en espejo y no se cruzan)
  const izq = (i0) => vapor(112, 350, 96, i0) + vapor(96, 366, 72, i0 + 2);
  return `<path d="M96 372 C110 336 150 326 200 326 C250 326 290 336 304 372 C290 402 250 410 200 408 C150 410 110 402 96 372 Z" fill="#fbf8f2"/>
    <path d="M118 362 C150 348 250 348 282 362 M112 382 C150 370 250 370 288 382" stroke="#d9cfbd" stroke-width="4" fill="none" stroke-linecap="round"/>
    <g class="vapores">${izq(0)}<g ${ESPEJO}>${izq(1)}</g></g>`;
}

// ---------- Cabeza completa ----------
// opciones: { pelo, barba, cejas, ojos, boca, rubor, toalla, capa }
// capa: color de la capa; tiene que contrastar con el fondo donde se muestra
export function cabeza(o = {}) {
  const id = `fi${++n}`;
  const cfg = { pelo: "crecido", barba: "sombra", cejas: "limpias", ojos: "feliz", boca: "sonrisa", rubor: true, toalla: false, capa: T.marino, ...o };
  const conBarba = cfg.barba === "perfilada" || cfg.barba === "desordenada";
  const p = pelo(cfg.pelo, id, conBarba), b = barba(cfg.barba, id);
  const sinBarba = !cfg.barba; // la línea de la mandíbula solo en caras afeitadas (con sombra de barba sobra)
  return `<svg viewBox="0 0 400 480" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true" focusable="false">
    <defs><clipPath id="${id}c"><path d="${CARA}"/></clipPath><clipPath id="${id}x"><path d="${CRANEO}"/></clipPath>
      <clipPath id="${id}b"><path d="${BARBA_P}"/></clipPath><clipPath id="${id}d"><path d="${BARBA_D}"/></clipPath>
      <clipPath id="${id}k"><path d="${CAPA}"/></clipPath>${p.defs || ""}</defs>
    ${capa(id, cfg.capa)}${cuello()}${papel()}${orejas()}
    <path d="${CARA}" fill="${T.piel}"/>
    <g clip-path="url(#${id}c)">${sinBarba ? sombraMejilla() : ""}${b.cara}${cfg.rubor ? rubor() : ""}</g>
    ${b.propia}
    <g clip-path="url(#${id}x)">${p.lados}</g>
    ${nariz()}${ojos(cfg.ojos)}${cejas(cfg.cejas)}
    ${boca(cfg.boca)}
    ${cfg.toalla ? toalla() : ""}
    ${p.libre ? p.arriba : `<g clip-path="url(#${id}x)">${p.arriba}</g>`}
  </svg>`;
}

export const ANTES = { pelo: "desordenado", barba: "desordenada", cejas: "pobladas", ojos: "aburrido", boca: "seria", rubor: false };
export const DESPUES = { pelo: "fade", barba: "perfilada", cejas: "limpias", ojos: "feliz", boca: "sonrisa", rubor: true };

// Resultado de cada servicio de negocio.json sobre la misma cabeza
export const RESULTADO = {
  corte: { pelo: "clasico", barba: "sombra" },
  fade: { pelo: "fade", barba: "sombra" },
  barba: { pelo: "crecido", barba: "perfilada" },
  "corte-barba": { pelo: "fade", barba: "perfilada" },
  ritual: { pelo: "crecido", barba: "", toalla: true, ojos: "cerrados", boca: "calma", rubor: true },
  nino: { pelo: "nino", barba: "", ojos: "grandes" },
  cejas: { pelo: "crecido", barba: "sombra", cejas: "limpias", ojos: "feliz" },
};

// ---------- Barberos ----------
// Cada uno con partes que reaccionan por CSS (.reacciona en el contenedor):
// .ojo-abierto/.ojo-guino, .boca-normal/.boca-feliz, .ceja, .herramienta
// Recortes por barbero: c = cara, x = cráneo, b = barba (si la tiene).
function ojoBarbero(x, clase) {
  return `<g class="${clase}"><g class="ojo-abierto"><ellipse cx="${x}" cy="200" rx="9" ry="10" fill="#fff"/><circle cx="${x + 1}" cy="202" r="5.5" fill="${T.noche}"/></g>
    <path class="ojo-guino" d="M${x - 11} 202 Q${x} 192 ${x + 11} 202" stroke="${T.noche}" stroke-width="${TRAZO}" fill="none" stroke-linecap="round"/></g>`;
}
// antebrazo de la ropa que sostiene la herramienta (sale por el borde de abajo del cuadro)
const brazo = (ropa) => `<path d="M318 342 C322 374 332 414 342 500" stroke="${ropa}" stroke-width="30" fill="none" stroke-linecap="round"/>`;

const BARBEROS = {
  andres: {
    piel: "#c98f68", sombra: "#ad7552",
    lados: `<path d="M100 140 L132 140 L134 196 L100 196 Z" fill="${T.pelo}"/><g ${ESPEJO}><path d="M100 140 L132 140 L134 196 L100 196 Z" fill="${T.pelo}"/></g>
      <path d="M268 160 L278 174 M264 170 L278 190" stroke="${T.hueso}" stroke-width="2.4" stroke-linecap="round"/>`,
    pelo: `<path d="M80 178 L122 178 L132 146 C148 132 170 126 200 126 C230 126 252 132 268 146 L278 178 L320 178 L320 30 L80 30 Z" fill="${T.pelo}"/>`,
    barba: `<path d="M180 260 C188 254 212 254 220 260" stroke="${T.pelo}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
    ropa: T.noche, detalle: T.rojo,
    herramienta: (b) => `<g class="herramienta maquina">${brazo(b.ropa)}<rect x="300" y="236" width="34" height="78" rx="12" fill="${T.acero}"/>
      <rect x="298" y="226" width="38" height="16" rx="3" fill="#cfd6df"/><path d="M300 226 l0 -8 M308 226 l0 -8 M316 226 l0 -8 M324 226 l0 -8 M332 226 l0 -8" stroke="#cfd6df" stroke-width="3"/>
      <circle cx="317" cy="270" r="4" fill="${T.rojo}"/><path d="M330 314 C350 340 362 390 356 470" stroke="${T.acero}" stroke-width="4" fill="none"/>
      <ellipse cx="318" cy="318" rx="22" ry="16" fill="#c98f68"/></g>`,
  },
  camilo: {
    piel: "#a8714f", sombra: "#8d5b3e",
    // rapado: el casquete va dentro de la cabeza (recortado por la cara), en color opaco
    lados: "",
    rapado: `<path d="M100 80 H300 V128 C250 110 150 110 100 128 Z" fill="${mezcla(T.pelo, "#a8714f", 0.35)}"/>`,
    pelo: "",
    // barba grande: silueta = cara estirada 38 % hacia abajo desde y = 196 (los lados arrancan pegados a la cara)
    siluetaBarba: trazar(escalar(CARA_B_MITAD, 200, 196, 1, 1.382)),
    barba: `<path data-recorte="b" d="M90 192 L132 192 L132 200 C134 236 148 252 168 256 C180 248 220 248 232 256 C252 252 266 236 268 200 L268 192 L310 192 L310 400 L90 400 Z" fill="${T.pelo}"/>
      <path d="M168 252 C180 240 194 242 200 248 C206 242 220 240 232 252 C220 258 210 256 200 254 C190 256 180 258 168 252 Z" fill="${T.pelo}"/>
      <ellipse cx="200" cy="272" rx="30" ry="14" fill="#a8714f"/>`,
    ropa: T.marino, detalle: T.hueso,
    herramienta: (b) => `<g class="herramienta toalla-mano">${brazo(b.ropa)}<path d="M292 262 C306 250 344 252 352 266 L346 318 C330 328 306 326 292 316 Z" fill="#ffffff" stroke="${T.acero}" stroke-width="3"/>
      <path d="M298 280 C314 286 330 286 346 280 M298 298 C314 304 330 304 346 298" stroke="#d9cfbd" stroke-width="3.5" fill="none"/>
      <g class="vapores">${[306, 322, 338].map((x, i) => `<path class="vapor" style="--i:${i}" d="M${x} 250 C${x - 8} 238 ${x + 8} 228 ${x} 216 C${x - 8} 204 ${x + 8} 196 ${x} 186" stroke="${T.acero}" stroke-width="4" fill="none" stroke-linecap="round"/>`).join("")}</g>
      <ellipse cx="318" cy="324" rx="22" ry="15" fill="#a8714f"/></g>`,
  },
  julian: {
    piel: "#e0b08c", sombra: "#c39170",
    lados: "",
    pelo: `<path d="M80 186 L124 186 L124 180 C128 152 140 134 158 126 C184 116 214 114 240 120 C254 124 266 132 272 146 L278 186 L320 186 L320 30 L80 30 Z" fill="#5a3a26"/>
      <path d="M171 74 C178 90 181 104 180 115" stroke="${mezcla(T.hueso, "#5a3a26", 0.5)}" stroke-width="${TRAZO_FINO}" fill="none" stroke-linecap="round"/>`,
    barba: `<path d="M168 254 C180 244 194 246 200 251 C206 246 220 244 232 254 C226 262 214 262 200 257 C186 262 174 262 168 254 Z" fill="#5a3a26"/>`,
    lentes: true,
    // camisa en acero: el hueso desaparecía contra el fondo hueso de la tarjeta
    ropa: T.acero, detalle: T.hueso,
    // la mano tapa la parte de abajo de los aros y no gira con las hojas
    herramienta: (b) => `<g class="herramienta tijera">${brazo(b.ropa)}<g class="hoja-a"><path d="M318 300 L350 214" stroke="#cfd6df" stroke-width="7" stroke-linecap="round"/><circle cx="310" cy="316" r="12" fill="none" stroke="${T.rojo}" stroke-width="6"/></g>
      <g class="hoja-b"><path d="M318 300 L286 214" stroke="#b8c2cf" stroke-width="7" stroke-linecap="round"/><circle cx="326" cy="316" r="12" fill="none" stroke="${T.rojo}" stroke-width="6"/></g>
      <ellipse cx="318" cy="332" rx="20" ry="13" fill="#e0b08c"/><circle cx="318" cy="300" r="4" fill="${T.noche}"/></g>`,
  },
};

export function barbero(id) {
  const b = BARBEROS[id];
  if (!b) return "";
  const k = `fb${++n}`;
  const dy = b.lentes ? -3 : 0; // con lentes, las cejas suben 3 u para no tocar el aro
  const lentes = b.lentes ? `<g fill="none" stroke="${T.noche}" stroke-width="4"><circle cx="170" cy="202" r="20"/><circle cx="230" cy="202" r="20"/><path d="M190 200 L210 200"/></g>` : "";
  const ceja = `<path d="M152 ${176 + dy} Q168 ${166 + dy} 186 ${172 + dy}" stroke="${T.pelo}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
  const barba = b.siluetaBarba ? b.barba.replace('data-recorte="b"', `clip-path="url(#${k}b)"`) : b.barba;
  const herramienta = b.herramienta(b);
  return `<svg viewBox="0 0 400 420" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <defs><clipPath id="${k}c"><path d="${CARA_B}"/></clipPath><clipPath id="${k}x"><path d="${CRANEO_B}"/></clipPath>${b.siluetaBarba ? `<clipPath id="${k}b"><path d="${b.siluetaBarba}"/></clipPath>` : ""}</defs>
    <path d="M60 420 C74 352 128 322 200 320 C272 322 326 352 340 420 Z" fill="${b.ropa}"/>
    <path d="M172 270 L172 326 L200 358 L228 326 L228 270 Z" fill="${b.sombra}"/>
    <path d="M174 326 L200 360 L226 326" fill="none" stroke="${b.detalle}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    <ellipse cx="125" cy="200" rx="13" ry="22" fill="${b.piel}"/><ellipse cx="275" cy="200" rx="13" ry="22" fill="${b.piel}"/>
    <path d="${CARA_B}" fill="${b.piel}"/>
    ${b.rapado ? `<g clip-path="url(#${k}c)">${b.rapado}</g>` : ""}<g clip-path="url(#${k}x)">${b.lados}</g>
    ${barba}
    <path d="M200 210 C196 224 190 232 193 238 C197 242 205 242 209 238" stroke="${b.sombra}" stroke-width="4" fill="none" stroke-linecap="round"/>
    ${ojoBarbero(170, "ojo-i")}${ojoBarbero(230, "ojo-d")}
    <g class="ceja">${ceja}<g ${ESPEJO}>${ceja}</g></g>
    ${lentes}
    <path class="boca-normal" d="M184 270 Q200 276 216 270" stroke="${T.noche}" stroke-width="${TRAZO}" fill="none" stroke-linecap="round"/>
    <g class="boca-feliz"><path d="M176 264 Q200 292 224 264 Q200 272 176 264 Z" fill="${T.noche}"/><path d="M183 267 Q200 273 217 267 L215 272 Q200 277 185 272 Z" fill="#fff"/></g>
    ${b.pelo ? `<g clip-path="url(#${k}x)">${b.pelo}</g>` : ""}
    ${herramienta}
  </svg>`;
}
