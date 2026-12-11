// =====================================================================
// whatsapp.mjs — Canal de WhatsApp con la API oficial de Meta (Cloud API).
//
// Flujo:
//   1. Meta verifica el webhook una vez:  GET /webhook?hub.challenge=...
//   2. Cada mensaje entrante llega como:   POST /webhook (JSON firmado)
//   3. El servidor responde 200 de inmediato (Meta reintenta si tarda),
//      procesa el mensaje con la IA y contesta por la Graph API.
//
// Variables (ver .env.example):
//   WA_VERIFY_TOKEN     texto que tú inventas y pones también en Meta
//   WA_APP_SECRET       "Clave secreta de la app" (valida la firma)
//   WA_TOKEN            token de acceso de la app
//   WA_PHONE_NUMBER_ID  id del número que envía
//   WA_API_VERSION      versión de la Graph API (defecto v23.0)
// Sin WA_TOKEN las respuestas solo se escriben en los logs.
// =====================================================================
import crypto from "node:crypto";
import { log, tel, recorte } from "./registro.mjs";

const VERSION = process.env.WA_API_VERSION || "v23.0";
const vistos = new Map(); // id de mensaje -> marca de tiempo (Meta puede reenviar el mismo)

export const whatsappConfigurado = () => Boolean(process.env.WA_TOKEN && process.env.WA_PHONE_NUMBER_ID);

// 1) Verificación del webhook
export function verificar(url) {
  const ok = url.searchParams.get("hub.mode") === "subscribe"
    && process.env.WA_VERIFY_TOKEN
    && url.searchParams.get("hub.verify_token") === process.env.WA_VERIFY_TOKEN;
  return ok ? url.searchParams.get("hub.challenge") : null;
}

// Firma: Meta firma el cuerpo con la clave secreta de la app (HMAC-SHA256).
// Sin esto, cualquiera podría mandar mensajes falsos "de" cualquier número.
export function firmaValida(cuerpoCrudo, cabecera) {
  const secreto = process.env.WA_APP_SECRET;
  if (!secreto || typeof cabecera !== "string" || !cabecera.startsWith("sha256=")) return false;
  const esperada = crypto.createHmac("sha256", secreto).update(cuerpoCrudo).digest();
  const recibida = Buffer.from(cabecera.slice(7), "hex");
  return recibida.length === esperada.length && crypto.timingSafeEqual(recibida, esperada);
}

// 2) Mensajes de un POST del webhook -> [{ id, telefono, nombre, tipo, texto }]
export function extraerMensajes(cuerpo) {
  const salida = [];
  for (const entrada of cuerpo?.entry ?? []) {
    for (const cambio of entrada.changes ?? []) {
      const v = cambio.value ?? {};
      const nombres = new Map((v.contacts ?? []).map((c) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages ?? []) {
        if (esRepetido(m.id)) continue;
        salida.push({ id: m.id, telefono: m.from, nombre: nombres.get(m.from) ?? "", tipo: m.type, texto: m.text?.body ?? "" });
      }
    }
  }
  return salida;
}

function esRepetido(id) {
  const ahora = Date.now();
  for (const [k, t] of vistos) if (ahora - t > 60 * 60 * 1000) vistos.delete(k);
  if (vistos.has(id)) return true;
  vistos.set(id, ahora);
  return false;
}

// 3) Enviar respuesta (y marcar como leído el mensaje recibido)
export async function enviarTexto(telefono, texto, responderA) {
  if (!whatsappConfigurado()) {
    log("wa", `(simulado, sin WA_TOKEN) → ${tel(telefono)}: "${recorte(texto, 100)}"`);
    return;
  }
  if (responderA) await graph({ messaging_product: "whatsapp", status: "read", message_id: responderA }).catch(() => {});
  await graph({ messaging_product: "whatsapp", to: telefono, type: "text", text: { body: texto.slice(0, 4000), preview_url: false } });
}

async function graph(cuerpo) {
  const r = await fetch(`https://graph.facebook.com/${VERSION}/${process.env.WA_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.WA_TOKEN}` },
    body: JSON.stringify(cuerpo),
  });
  if (!r.ok) throw new Error(`WhatsApp respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);
}
