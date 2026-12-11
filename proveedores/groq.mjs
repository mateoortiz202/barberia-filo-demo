// =====================================================================
// proveedores/groq.mjs — Implementación GRATUITA con Groq (GPT-OSS).
// API compatible con OpenAI: herramientas como { type: "function" }.
// Clave gratis: https://console.groq.com/keys -> variable GROQ_API_KEY
// Plan gratis: ~8.000 tokens por minuto; suficiente para demos.
// =====================================================================
import { MAX_PASOS } from "./index.mjs";
import { log, sumarTokens, corto, seg, miles, recorte, DETALLE } from "../registro.mjs";

const MODELO = process.env.GROQ_MODELO || "openai/gpt-oss-120b";
// Razonamiento "medium": con "low" el modelo no usaba las herramientas y
// confundía "mañana" (día siguiente) con "en la mañana". Cuesta algo más
// de tokens, pero agendar exige entender bien fechas y horas.
const RAZONAMIENTO = process.env.GROQ_RAZONAMIENTO || "medium";
const ESPERA_MAXIMA_S = 30;

// Modelo de respaldo: el plan gratis tiene un tope de tokens POR DÍA y por
// modelo (200.000 en GPT-OSS). Si el principal se agota, se usa este, que
// tiene su propia cuota. Vacío = sin respaldo.
const RESPALDO = process.env.GROQ_MODELO_RESPALDO ?? "openai/gpt-oss-20b";
const bloqueadoHasta = new Map(); // modelo -> momento en que vuelve a estar disponible

export async function conversar({ system, historial, herramientas, ejecutar }) {
  const mensajes = [{ role: "system", content: system }, ...historial];
  const tools = herramientas.map((h) => ({
    type: "function",
    function: { name: h.nombre, description: h.descripcion, parameters: h.parametros },
  }));

  for (let paso = 0; paso < MAX_PASOS; paso++) {
    const mensaje = await llamar({ messages: mensajes, tools }, paso + 1);
    // Algunos modelos (Qwen) incluyen su razonamiento entre <think></think>: se quita
    const texto = (mensaje.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    if (!mensaje.tool_calls?.length) {
      if (!texto) log("ia", "⚠ el modelo respondió vacío; se pide repetir");
      return texto || "¿Me repites, por favor?";
    }

    // El modelo pidió herramientas: se ejecutan y se le devuelven los resultados
    mensajes.push({ role: "assistant", content: mensaje.content ?? "", tool_calls: mensaje.tool_calls });
    for (const llamada of mensaje.tool_calls) {
      let args = {};
      try { args = JSON.parse(llamada.function.arguments || "{}"); } catch { /* args inválidos: la herramienta lo reporta */ }
      const resultado = await ejecutar(llamada.function.name, args);
      mensajes.push({ role: "tool", tool_call_id: llamada.id, content: JSON.stringify(resultado) });
    }
  }
  log("ia", `⚠ se agotaron los ${MAX_PASOS} pasos sin respuesta final (el modelo siguió pidiendo herramientas)`);
  return "Uy, me enredé con eso 😅. ¿Me lo dices de otra forma?";
}

// Prueba el modelo principal y, si está saturado por un buen rato, el de respaldo
async function llamar(cuerpo, paso) {
  const disponibles = [MODELO, RESPALDO].filter(Boolean);
  const candidatos = disponibles.filter((m) => (bloqueadoHasta.get(m) ?? 0) <= Date.now());
  for (const m of disponibles.filter((x) => !candidatos.includes(x))) {
    log("ia", `${corto(m)} sigue bloqueado ${seg(bloqueadoHasta.get(m) - Date.now())} más; se salta`);
  }
  let ultimoError;
  for (const modelo of candidatos) {
    try {
      return await llamarModelo(cuerpo, modelo, paso);
    } catch (err) {
      if (err.codigo !== "SATURADO") throw err;
      bloqueadoHasta.set(modelo, Date.now() + err.esperaS * 1000);
      const siguiente = candidatos[candidatos.indexOf(modelo) + 1];
      log("ia", `✖ ${corto(modelo)} bloqueado por ${Math.ceil(err.esperaS / 60)} min (${err.limite})${siguiente ? ` → se usa ${corto(siguiente)}` : " → no queda otro modelo"}`);
      ultimoError = err;
    }
  }
  throw ultimoError ?? Object.assign(new Error("Todos los modelos de Groq están bloqueados"), { codigo: "SATURADO", esperaS: 60 });
}

async function llamarModelo(cuerpo, modelo, paso, intento = 0) {
  if (!process.env.GROQ_API_KEY) throw new Error("Falta GROQ_API_KEY (ver .env.example)");
  const t0 = Date.now();
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model: modelo,
      ...cuerpo,
      temperature: 0.3,
      ...(modelo.startsWith("openai/gpt-oss") && { reasoning_effort: RAZONAMIENTO }),
    }),
  });

  // 429: cuota por minuto agotada. Se espera y se reintenta una vez; si
  // sigue, el servidor responde con un aviso claro (código SATURADO).
  if (r.status === 429) {
    const espera = Number(r.headers.get("retry-after")) || 10;
    const cuerpo429 = await r.text();
    // Groq dice en el mensaje qué límite se pasó: TPM/RPM (minuto) o TPD/RPD (día)
    const limite = /per day|TPD|RPD/i.test(cuerpo429) ? "tope DIARIO" : /per minute|TPM|RPM/i.test(cuerpo429) ? "tope por minuto" : "límite";
    log("ia", `✖ 429 ${corto(modelo)} paso ${paso}: ${limite}, pide esperar ${espera} s · ${recorte((cuerpo429.match(/"message":"([^"]+)/)?.[1] ?? cuerpo429).replace(/ in organization `[^`]*`/, "").replace(/ service tier `[^`]*`/, ""), 160)}`);
    if (intento < 2 && espera <= ESPERA_MAXIMA_S) {
      log("ia", `  ↻ espero ${espera} s y reintento (${intento + 1}/2)`);
      await new Promise((ok) => setTimeout(ok, espera * 1000 + 500));
      return llamarModelo(cuerpo, modelo, paso, intento + 1);
    }
    throw Object.assign(new Error(`Groq saturado (429) en ${modelo}, pide esperar ${espera}s`), { codigo: "SATURADO", esperaS: espera, limite });
  }

  if (!r.ok) {
    const texto = await r.text();
    log("ia", `✖ ${r.status} ${corto(modelo)} paso ${paso}: ${recorte(texto, 200)}`);
    // A veces el modelo arma mal la llamada a una herramienta: se reintenta una vez
    if (r.status === 400 && texto.includes("tool_use_failed") && intento === 0) {
      log("ia", "  ↻ el modelo armó mal la llamada a una herramienta; reintento");
      return llamarModelo(cuerpo, modelo, paso, 1);
    }
    throw new Error(`Groq respondió ${r.status}: ${texto.slice(0, 300)}`);
  }

  const j = await r.json();
  const mensaje = j.choices[0].message;
  const entrada = j.usage?.prompt_tokens ?? 0, salida = j.usage?.completion_tokens ?? 0;
  sumarTokens(modelo, entrada, salida);
  const quedanMinuto = r.headers.get("x-ratelimit-remaining-tokens");
  const pide = mensaje.tool_calls?.length
    ? "pide " + mensaje.tool_calls.map((c) => c.function.name).join(", ")
    : `responde (${(mensaje.content ?? "").length} car.)`;
  log("ia", `${corto(modelo)} paso ${paso} · ${seg(Date.now() - t0)} · ${miles(entrada)}+${miles(salida)} tok` +
    `${quedanMinuto ? ` · quedan ${miles(Number(quedanMinuto))} tok este minuto` : ""} · ${pide}`);
  if (DETALLE && mensaje.reasoning) log("ia", `  razonamiento: ${recorte(mensaje.reasoning)}`);
  return mensaje;
}
