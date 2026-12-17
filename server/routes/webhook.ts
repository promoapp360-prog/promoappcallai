import express, { Router } from "express";
import { config } from "../config.js";
import { isNotNull } from "drizzle-orm";
import { db } from "../db.js";
import { tenants } from "../../shared/schema.js";
import { parseHumanReplies, parseInbound, verifyAnySignature } from "../kapso.js";
import { acceptInbound, recordHumanReply } from "../conversation.js";

export const webhookRouter = Router();

/** Secret accettati: quello nei Secrets di Replit (se c'è) più quelli salvati nelle schede dei clienti. */
async function webhookSecrets(): Promise<string[]> {
  const rows = await db
    .select({ s: tenants.kapsoWebhookSecret })
    .from(tenants)
    .where(isNotNull(tenants.kapsoWebhookSecret));
  return [config.kapsoWebhookSecret, ...rows.map((r) => r.s ?? "")].filter((s) => s.length > 0);
}

// Corpo grezzo: la firma si calcola sui byte ricevuti, non sul JSON ricostruito.
webhookRouter.post("/webhook/kapso", express.raw({ type: "*/*", limit: "512kb" }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  let secrets: string[];
  try {
    secrets = await webhookSecrets();
  } catch (error) {
    console.error("[webhook] errore nel leggere i secret:", String(error).slice(0, 300));
    res.status(500).json({ error: "errore interno" }); // Kapso riproverà
    return;
  }
  if (!verifyAnySignature(raw, req.get("X-Webhook-Signature"), secrets)) {
    // Solo indizi per la diagnosi: mai il valore del secret o della firma.
    console.warn(
      `[webhook] firma non valida: firma ricevuta ${req.get("X-Webhook-Signature") ? "sì" : "no"}, ` +
        `secret disponibili ${secrets.length} (Secrets di Replit: ${config.kapsoWebhookSecret ? "sì" : "no"})`,
    );
    res.status(401).json({ error: "firma non valida" });
    return;
  }

  const event = req.get("X-Webhook-Event") ?? "";
  if (event === "whatsapp.message.sent") {
    // Interessano solo i messaggi scritti a mano dall'app WhatsApp Business: mettono in silenzio l'assistente.
    try {
      const body: unknown = JSON.parse(raw.toString("utf8"));
      let registrati = 0;
      for (const reply of parseHumanReplies(body)) if (await recordHumanReply(reply)) registrati++;
      if (registrati) console.log(`[webhook] risposte scritte da una persona registrate: ${registrati}`);
      res.status(200).json({ ok: true, persona: registrati });
    } catch (error) {
      console.error("[webhook] errore sui messaggi inviati:", String(error).slice(0, 300));
      res.status(500).json({ error: "errore interno" });
    }
    return;
  }
  if (event !== "whatsapp.message.received") {
    res.status(200).json({ ok: true, ignorato: event || "evento sconosciuto" });
    return;
  }

  let body: unknown;
  try {
    body = JSON.parse(raw.toString("utf8"));
  } catch {
    res.status(400).json({ error: "JSON non valido" });
    return;
  }

  // Registra subito (scarta i doppioni), risponde 200 entro i 10 secondi richiesti, poi elabora.
  const jobs: Array<() => Promise<void>> = [];
  try {
    for (const msg of parseInbound(body)) {
      const job = await acceptInbound(msg);
      if (job) jobs.push(job);
    }
  } catch (error) {
    console.error("[webhook] errore di registrazione:", String(error).slice(0, 300));
    res.status(500).json({ error: "errore interno" }); // Kapso riproverà
    return;
  }
  console.log(`[webhook] evento ricevuto, messaggi da elaborare: ${jobs.length}`);
  res.status(200).json({ ok: true, ricevuti: jobs.length });

  for (const job of jobs) {
    job().catch((e) => console.error("[webhook] errore di elaborazione:", String(e).slice(0, 300)));
  }
});
