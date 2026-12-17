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

/** Vero se la firma corrisponde ad almeno uno dei secret (uno per ogni webhook/numero). */
export function verifyAnySignature(rawBody: Buffer, signature: string | undefined, secrets: string[]): boolean {
  return secrets.some((s) => verifySignature(rawBody, signature, s));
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

/** Messaggio scritto da una persona dell'attività con l'app WhatsApp Business (numeri in coesistenza). */
export interface HumanReply {
  messageId: string;
  phoneNumberId: string;
  to: string;
  text: string;
  sentAt: Date;
}

type Json = Record<string, any>;

function toDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const d = typeof v === "string" && /^\d+$/.test(v) ? new Date(Number(v) * 1000) : new Date(v as string);
  return Number.isNaN(d.getTime()) ? null : d;
}

function phone(v: unknown): string {
  return String(v ?? "").replace(/[^\d+]/g, "");
}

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
    const from = phone(conv.phone_number ?? msg.from);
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

/**
 * Estrae da un evento whatsapp.message.sent solo i messaggi scritti a mano dall'app WhatsApp Business
 * (origin "business_app"). Quelli inviati dall'assistente (origin "cloud_api") si ignorano.
 */
export function parseHumanReplies(body: unknown): HumanReply[] {
  const out: HumanReply[] = [];
  for (const item of toItems(body)) {
    const msg = item?.message;
    const conv = item?.conversation ?? {};
    const kapso = msg?.kapso ?? {};
    if (!msg?.id || kapso.origin !== "business_app") continue;
    if (kapso.direction && kapso.direction !== "outbound") continue;
    const phoneNumberId = String(item.phone_number_id ?? conv.phone_number_id ?? "");
    const to = phone(conv.phone_number ?? msg.to);
    if (!phoneNumberId || !to) continue;
    const text =
      (typeof kapso.content === "string" && kapso.content) || (typeof msg.text?.body === "string" && msg.text.body) || "";
    out.push({
      messageId: String(msg.id),
      phoneNumberId,
      to,
      text: (text || `[messaggio di tipo ${String(msg.type ?? "sconosciuto")}]`).slice(0, 4000),
      sentAt: toDate(msg.timestamp) ?? new Date(),
    });
  }
  return out;
}

// ---------- Invio ----------

export class KapsoError extends Error {}

/**
 * Spunte blu e "sta scrivendo…" sul messaggio del cliente, mentre l'assistente prepara la risposta.
 * L'indicatore sparisce con la risposta o dopo circa 25 secondi. Non blocca mai la risposta.
 */
export async function markReadTyping(phoneNumberId: string, messageId: string): Promise<void> {
  if (!config.kapsoApiKey || !messageId) return;
  const url = `${config.kapsoBaseUrl}/meta/whatsapp/v24.0/${encodeURIComponent(phoneNumberId)}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "X-API-Key": config.kapsoApiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        status: "read",
        message_id: messageId,
        typing_indicator: { type: "text" },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) console.warn(`[typing] non riuscito (${res.status}): ${(await res.text()).slice(0, 200)}`);
  } catch (e) {
    console.warn("[typing] non riuscito:", String(e).slice(0, 200));
  }
}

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
