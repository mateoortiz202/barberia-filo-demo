// =====================================================================
// proveedores/claude.mjs — Implementación con Claude (Anthropic).
// Ciclo manual de herramientas: el modelo responde con bloques "tool_use",
// se ejecutan y se devuelven como "tool_result" en un mensaje del usuario.
// Credenciales: `ant auth login` o la variable ANTHROPIC_API_KEY.
// Modelo configurable con CLAUDE_MODELO.
// =====================================================================
import Anthropic from "@anthropic-ai/sdk";
import { MAX_PASOS } from "./index.mjs";

const MODELO = process.env.CLAUDE_MODELO || "claude-opus-5-5";
let client = null; // se crea en la primera petición

export async function conversar({ system, historial, herramientas, ejecutar }) {
  client ??= new Anthropic();
  const tools = herramientas.map((h) => ({ name: h.nombre, description: h.descripcion, input_schema: h.parametros }));
  const messages = historial.map((m) => ({ role: m.role, content: m.content }));

  for (let paso = 0; paso < MAX_PASOS; paso++) {
    const response = await client.messages.create({
      model: MODELO,
      max_tokens: 4000,
      output_config: { effort: "low" }, // chat de agenda: rápido y barato
      system,
      tools,
      messages,
    });

    if (response.stop_reason === "refusal") return "Con eso no te puedo ayudar. ¿Te ayudo a agendar una cita?";
    const texto = response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (response.stop_reason !== "tool_use") return texto || "¿Me repites, por favor?";

    messages.push({ role: "assistant", content: response.content });
    const resultados = [];
    for (const bloque of response.content.filter((b) => b.type === "tool_use")) {
      const resultado = await ejecutar(bloque.name, bloque.input);
      resultados.push({ type: "tool_result", tool_use_id: bloque.id, content: JSON.stringify(resultado) });
    }
    messages.push({ role: "user", content: resultados });
  }
  return "Uy, me enredé con eso 😅. ¿Me lo dices de otra forma?";
}
