import express, { Router } from "express";
import { config } from "../config.js";
import { parseInbound, verifySignature } from "../kapso.js";
import { acceptInbound } from "../conversation.js";

export const webhookRouter = Router();

// Corpo grezzo: la firma si calcola sui byte ricevuti, non sul JSON ricostruito.
webhookRouter.post("/webhook/kapso", express.raw({ type: "*/*", limit: "512kb" }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!verifySignature(raw, req.get("X-Webhook-Signature"), config.kapsoWebhookSecret)) {
    res.status(401).json({ error: "firma non valida" });
    return;
  }

  const event = req.get("X-Webhook-Event") ?? "";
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
  res.status(200).json({ ok: true, ricevuti: jobs.length });

  for (const job of jobs) {
    job().catch((e) => console.error("[webhook] errore di elaborazione:", String(e).slice(0, 300)));
  }
});
