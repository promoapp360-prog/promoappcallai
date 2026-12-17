import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { config } from "./config.js";
import { buildSystemPrompt, type PromptInput } from "./prompt.js";

export const AZIONI = ["rispondi", "raccogli_contatto", "passa_a_persona", "cliente_esistente", "fuori_tema"] as const;

export const decisionSchema = z.object({
  risposta: z.string(),
  azione: z.enum(AZIONI),
  contatto: z
    .object({
      nome: z.string(),
      attivita: z.string(),
      telefono: z.string(),
    })
    .nullable(),
  motivo: z.string().nullable(),
});
export type Decision = z.infer<typeof decisionSchema>;

export interface Turn {
  role: "user" | "assistant";
  text: string;
}

export interface BrainResult {
  ok: boolean; // false = assistente non disponibile o ha rifiutato: si passa a una persona
  decision: Decision | null;
  meta: Record<string, unknown>;
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic({ maxRetries: 2, timeout: 60_000 });
  return client;
}

/** Unisce i turni consecutivi dello stesso ruolo e fa iniziare la conversazione con il cliente. */
export function toMessages(turns: Turn[]): Anthropic.Beta.BetaMessageParam[] {
  const merged: Turn[] = [];
  for (const t of turns) {
    const text = t.text.trim();
    if (!text) continue;
    const last = merged[merged.length - 1];
    if (last && last.role === t.role) last.text += `\n${text}`;
    else merged.push({ role: t.role, text });
  }
  while (merged.length && merged[0].role !== "user") merged.shift();
  return merged.map((t) => ({ role: t.role, content: t.text }));
}

/** Chiamata singola con risposta strutturata (analisi e proposte). null se non riesce. */
export async function structured<T extends z.ZodType>(system: string, user: string, schema: T, maxTokens = 4000): Promise<z.infer<T> | null> {
  try {
    const response = await getClient().beta.messages.parse({
      model: config.claudeModel,
      max_tokens: maxTokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: user }],
      output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
    });
    if (response.stop_reason === "refusal") return null;
    return (response.parsed_output as z.infer<T>) ?? null;
  } catch (error) {
    console.error("[analisi] errore:", String(error).slice(0, 300));
    return null;
  }
}

export async function decide(input: PromptInput, turns: Turn[]): Promise<BrainResult> {
  const messages = toMessages(turns);
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return { ok: false, decision: null, meta: { error: "nessun messaggio del cliente" } };
  }
  try {
    const response = await getClient().beta.messages.parse({
      model: config.claudeModel,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      cache_control: { type: "ephemeral" },
      system: buildSystemPrompt(input),
      messages,
      output_config: { effort: config.claudeEffort, format: betaZodOutputFormat(decisionSchema) },
    });
    const meta: Record<string, unknown> = {
      model: response.model,
      stop_reason: response.stop_reason,
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
      cache_read_tokens: response.usage.cache_read_input_tokens ?? 0,
    };
    if (response.stop_reason === "refusal" || !response.parsed_output) {
      return { ok: false, decision: null, meta };
    }
    const decision = response.parsed_output;
    if (!decision.risposta.trim()) return { ok: false, decision: null, meta };
    return { ok: true, decision, meta: { ...meta, azione: decision.azione } };
  } catch (error) {
    const detail =
      error instanceof Anthropic.APIError ? `API ${error.status ?? ""}: ${error.message}` : String(error);
    console.error("[brain] errore:", detail);
    return { ok: false, decision: null, meta: { error: detail.slice(0, 300) } };
  }
}
