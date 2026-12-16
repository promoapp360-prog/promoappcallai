import crypto from "node:crypto";
import { config } from "./config.js";

// ---------- Firma del webhook ----------

/** Verifica X-Webhook-Signature = HMAC-SHA256(secret, corpo grezzo) in esadecimale. */
export function verifySignature(rawBody: Buffer, signature: string | undefined, secret: string): boolean {
  if (!secret || !signature) return false;
  const sig = signature.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(sig, "hex"));
}

// ---------- Lettura dei messaggi in arrivo ----------

export interface InboundMessage {
  messageId: string;
  phoneNumberId: string;
  from: string; // telefono del cliente, formato E.164 senza spazi
  contactName: string;
  text: string; // vuoto se il messaggio non è leggibile come testo
  type: string;
}

type Json = Record<string, any>;

function toItems(body: unknown): Json[] {
  if (Array.isArray(body)) return body as Json[];
  if (body && typeof body === "object") {
    const b = body as Json;
    if (Array.isArray(b.data)) return b.data as Json[];
    if (Array.isArray(b.events)) return b.events as Json[];
    return [b];
  }
  return [];
}

/** Estrae i messaggi in arrivo da un evento whatsapp.message.received (singolo o in lotto). */
export function parseInbound(body: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  for (const item of toItems(body)) {
    const msg = item?.message;
    const conv = item?.conversation ?? {};
    if (!msg?.id) continue;
    const kapso = msg.kapso ?? {};
    if (kapso.direction && kapso.direction !== "inbound") continue;
    const phoneNumberId = String(item.phone_number_id ?? conv.phone_number_id ?? "");
    const from = String(conv.phone_number ?? msg.from ?? "").replace(/[^\d+]/g, "");
    if (!phoneNumberId || !from) continue;
    const text =
      (typeof kapso.content === "string" && kapso.content) ||
      (typeof msg.text?.body === "string" && msg.text.body) ||
      (typeof kapso.transcript === "string" && kapso.transcript) ||
      "";
    out.push({
      messageId: String(msg.id),
      phoneNumberId,
      from,
      contactName: String(conv.kapso?.contact_name ?? ""),
      text: text.slice(0, 4000),
      type: String(msg.type ?? "text"),
    });
  }
  return out;
}

// ---------- Invio ----------

export class KapsoError extends Error {}

/** Invia un messaggio di testo. Va chiamata solo dentro la finestra delle 24 ore. */
export async function sendText(phoneNumberId: string, to: string, body: string): Promise<string | null> {
  if (!config.kapsoApiKey) throw new KapsoError("KAPSO_API_KEY non impostata");
  const url = `${config.kapsoBaseUrl}/meta/whatsapp/v24.0/${encodeURIComponent(phoneNumberId)}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "X-API-Key": config.kapsoApiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: to.replace(/^\+/, ""),
      type: "text",
      text: { body: body.slice(0, 4096) },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new KapsoError(`Invio non riuscito (${res.status}): ${detail}`);
  }
  const data = (await res.json().catch(() => ({}))) as Json;
  return data?.messages?.[0]?.id ?? null;
}
