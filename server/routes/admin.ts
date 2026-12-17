import express, { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.js";
import {
  categoryInputSchema,
  categoryTemplates,
  contacts,
  handoffs,
  leads,
  messages,
  PASSWORD_MIN,
  proposte,
  tenantInputSchema,
  tenants,
} from "../../shared/schema.js";
import {
  checkPassword,
  isInitialPassword,
  requireAdmin,
  resetAttempts,
  setPassword,
  tooManyAttempts,
} from "../auth.js";
import { resumeBot, sendManualReply, WindowClosedError } from "../conversation.js";
import { isWithinWindow } from "../window.js";
import { approvaProposta } from "../learning.js";
import { computeStats, generaReport, ultimoReport } from "../analytics.js";

export const adminRouter = Router();
adminRouter.use(express.json({ limit: "256kb" }));

const id = (req: Request) => {
  const n = Number(req.params.id);
  return Number.isInteger(n) && n > 0 ? n : null;
};

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

function bad(res: Response, error: unknown) {
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
    return;
  }
  res.status(400).json({ error: error instanceof Error ? error.message : "Richiesta non valida" });
}

// ---------- Accesso ----------

adminRouter.post("/auth/login", async (req, res) => {
  const ip = req.ip ?? "?";
  if (tooManyAttempts(ip)) {
    res.status(429).json({ error: "Troppi tentativi. Riprova tra 15 minuti." });
    return;
  }
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!(await checkPassword(password))) {
    res.status(401).json({ error: "Password errata" });
    return;
  }
  resetAttempts(ip);
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: "Errore di sessione" });
    req.session.admin = true;
    res.json({ ok: true });
  });
});

adminRouter.post("/auth/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

adminRouter.get("/auth/me", async (req, res) => {
  res.json({ admin: !!req.session.admin, passwordIniziale: req.session.admin ? await isInitialPassword() : undefined });
});

adminRouter.use(requireAdmin);

adminRouter.post("/auth/password", async (req, res) => {
  try {
    const body = z.object({ attuale: z.string(), nuova: z.string().min(PASSWORD_MIN) }).parse(req.body);
    if (!(await checkPassword(body.attuale))) {
      res.status(400).json({ error: "La password attuale non è corretta" });
      return;
    }
    await setPassword(body.nuova);
    res.json({ ok: true });
  } catch (e) {
    bad(res, e);
  }
});

// ---------- Riepilogo ----------

adminRouter.get("/summary", async (_req, res) => {
  const [l] = await db.select({ n: sql<number>`count(*)::int` }).from(leads).where(eq(leads.stato, "nuovo"));
  const [h] = await db.select({ n: sql<number>`count(*)::int` }).from(handoffs).where(eq(handoffs.stato, "aperto"));
  const [t] = await db.select({ n: sql<number>`count(*)::int` }).from(tenants);
  res.json({ leadNuovi: l.n, passaggiAperti: h.n, clienti: t.n });
});

// ---------- Da imparare (proposte dallo staff) ----------

adminRouter.get("/proposte", async (req, res) => {
  const stato = z.enum(["proposta", "approvata", "scartata"]).catch("proposta").parse(req.query.stato);
  const rows = await db
    .select({ p: proposte, tenantNome: tenants.nome })
    .from(proposte)
    .innerJoin(tenants, eq(tenants.id, proposte.tenantId))
    .where(eq(proposte.stato, stato))
    .orderBy(desc(proposte.createdAt))
    .limit(200);
  res.json(rows.map((r) => ({ ...r.p, tenantNome: r.tenantNome })));
});

adminRouter.post("/proposte/:id/approva", async (req, res) => {
  const pid = id(req);
  try {
    const body = z.object({ domanda: z.string(), risposta: z.string() }).parse(req.body);
    const row = pid ? await approvaProposta(pid, body) : null;
    if (!row) return void res.status(404).json({ error: "Proposta non trovata" });
    res.json(row);
  } catch (e) {
    bad(res, e);
  }
});

adminRouter.post("/proposte/:id/scarta", async (req, res) => {
  const pid = id(req);
  const [row] = pid ? await db.update(proposte).set({ stato: "scartata" }).where(eq(proposte.id, pid)).returning() : [];
  if (!row) return void res.status(404).json({ error: "Proposta non trovata" });
  res.json(row);
});

// ---------- Analisi ----------

const giorniParam = (v: unknown) => z.coerce.number().int().min(1).max(365).catch(30).parse(v);

adminRouter.get("/tenants/:id/analisi", async (req, res) => {
  const tid = id(req);
  if (!tid) return void res.status(404).json({ error: "Cliente non trovato" });
  const [stats, report] = await Promise.all([computeStats(tid, giorniParam(req.query.giorni)), ultimoReport(tid)]);
  res.json({ stats, report });
});

adminRouter.post("/tenants/:id/analisi/ai", async (req, res) => {
  const tid = id(req);
  if (!tid) return void res.status(404).json({ error: "Cliente non trovato" });
  const report = await generaReport(tid, giorniParam(req.body?.giorni));
  if (!report) return void res.status(502).json({ error: "Analisi non riuscita, riprova tra poco." });
  res.json(report);
});

// ---------- Categorie ----------

adminRouter.get("/categories", async (_req, res) => {
  res.json(await db.select().from(categoryTemplates).orderBy(asc(categoryTemplates.nome)));
});

adminRouter.put("/categories/:key", async (req, res) => {
  try {
    const input = categoryInputSchema.parse({ ...req.body, key: req.params.key });
    const [row] = await db
      .insert(categoryTemplates)
      .values(input)
      .onConflictDoUpdate({
        target: categoryTemplates.key,
        set: { nome: input.nome, istruzioni: input.istruzioni, schedaBase: input.schedaBase },
      })
      .returning();
    res.json(row);
  } catch (e) {
    bad(res, e);
  }
});

// ---------- Clienti ----------

/** Il secret del webhook non torna mai al browser: solo se è impostato. */
function pubblico<T extends { kapsoWebhookSecret: string | null }>(row: T) {
  const { kapsoWebhookSecret, ...resto } = row;
  return { ...resto, haSecretWebhook: !!kapsoWebhookSecret };
}

adminRouter.get("/tenants", async (_req, res) => {
  res.json((await db.select().from(tenants).orderBy(asc(tenants.nome))).map(pubblico));
});

adminRouter.get("/tenants/:id", async (req, res) => {
  const tid = id(req);
  const [row] = tid ? await db.select().from(tenants).where(eq(tenants.id, tid)) : [];
  if (!row) return void res.status(404).json({ error: "Cliente non trovato" });
  res.json(pubblico(row));
});

adminRouter.post("/tenants", async (req, res) => {
  try {
    const { kapsoWebhookSecret, ...input } = tenantInputSchema.parse(req.body);
    const [row] = await db
      .insert(tenants)
      .values({ ...input, kapsoWebhookSecret: kapsoWebhookSecret || null })
      .returning();
    res.status(201).json(pubblico(row));
  } catch (e) {
    if (isUniqueViolation(e)) return void res.status(409).json({ error: "Slug o numero WhatsApp già usati" });
    bad(res, e);
  }
});

adminRouter.put("/tenants/:id", async (req, res) => {
  const tid = id(req);
  if (!tid) return void res.status(404).json({ error: "Cliente non trovato" });
  try {
    const { kapsoWebhookSecret, ...input } = tenantInputSchema.parse(req.body);
    const [row] = await db
      .update(tenants)
      .set({ ...input, ...(kapsoWebhookSecret ? { kapsoWebhookSecret } : {}), updatedAt: new Date() })
      .where(eq(tenants.id, tid))
      .returning();
    if (!row) return void res.status(404).json({ error: "Cliente non trovato" });
    res.json(pubblico(row));
  } catch (e) {
    if (isUniqueViolation(e)) return void res.status(409).json({ error: "Slug o numero WhatsApp già usati" });
    bad(res, e);
  }
});

// ---------- Conversazioni ----------

adminRouter.get("/tenants/:id/conversations", async (req, res) => {
  const tid = id(req);
  if (!tid) return void res.status(404).json({ error: "Cliente non trovato" });
  const rows = await db
    .select({
      id: contacts.id,
      nome: contacts.nome,
      waPhone: contacts.waPhone,
      botPaused: contacts.botPaused,
      lastInboundAt: contacts.lastInboundAt,
      ultimo: sql<string | null>`(select body from messages m where m.contact_id = ${contacts.id} order by m.created_at desc, m.id desc limit 1)`,
      ultimoAt: sql<string | null>`(select max(created_at) from messages m where m.contact_id = ${contacts.id})`,
    })
    .from(contacts)
    .where(eq(contacts.tenantId, tid))
    .orderBy(desc(sql`coalesce((select max(created_at) from messages m where m.contact_id = ${contacts.id}), ${contacts.createdAt})`))
    .limit(200);
  res.json(rows.map((r) => ({ ...r, finestraAperta: isWithinWindow(r.lastInboundAt) })));
});

adminRouter.get("/contacts/:id/messages", async (req, res) => {
  const cid = id(req);
  const [contact] = cid ? await db.select().from(contacts).where(eq(contacts.id, cid)) : [];
  if (!contact) return void res.status(404).json({ error: "Conversazione non trovata" });
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.contactId, contact.id))
    .orderBy(asc(messages.createdAt), asc(messages.id))
    .limit(500);
  res.json({ contact: { ...contact, finestraAperta: isWithinWindow(contact.lastInboundAt) }, messages: rows });
});

adminRouter.post("/contacts/:id/reply", async (req, res) => {
  const cid = id(req);
  if (!cid) return void res.status(404).json({ error: "Conversazione non trovata" });
  try {
    const { testo } = z.object({ testo: z.string().trim().min(1).max(4000) }).parse(req.body);
    await sendManualReply(cid, testo);
    res.json({ ok: true });
  } catch (e) {
    if (e instanceof WindowClosedError) return void res.status(409).json({ error: e.message });
    bad(res, e);
  }
});

adminRouter.post("/contacts/:id/resume", async (req, res) => {
  const cid = id(req);
  if (!cid) return void res.status(404).json({ error: "Conversazione non trovata" });
  await resumeBot(cid);
  res.json({ ok: true });
});

adminRouter.post("/contacts/:id/pause", async (req, res) => {
  const cid = id(req);
  if (!cid) return void res.status(404).json({ error: "Conversazione non trovata" });
  await db.update(contacts).set({ botPaused: true }).where(eq(contacts.id, cid));
  res.json({ ok: true });
});

// ---------- Contatti raccolti e passaggi a una persona ----------

adminRouter.get("/leads", async (req, res) => {
  const tid = Number(req.query.tenantId) || null;
  const rows = await db
    .select({ lead: leads, tenantNome: tenants.nome })
    .from(leads)
    .innerJoin(tenants, eq(tenants.id, leads.tenantId))
    .where(tid ? eq(leads.tenantId, tid) : undefined)
    .orderBy(desc(leads.createdAt))
    .limit(300);
  res.json(rows.map((r) => ({ ...r.lead, tenantNome: r.tenantNome })));
});

adminRouter.patch("/leads/:id", async (req, res) => {
  const lid = id(req);
  try {
    const { stato } = z.object({ stato: z.enum(["nuovo", "contattato", "chiuso"]) }).parse(req.body);
    const [row] = lid ? await db.update(leads).set({ stato }).where(eq(leads.id, lid)).returning() : [];
    if (!row) return void res.status(404).json({ error: "Contatto non trovato" });
    res.json(row);
  } catch (e) {
    bad(res, e);
  }
});

adminRouter.get("/handoffs", async (req, res) => {
  const stato = req.query.stato === "chiuso" ? "chiuso" : "aperto";
  const rows = await db
    .select({ handoff: handoffs, tenantNome: tenants.nome, contactNome: contacts.nome, waPhone: contacts.waPhone, lastInboundAt: contacts.lastInboundAt })
    .from(handoffs)
    .innerJoin(tenants, eq(tenants.id, handoffs.tenantId))
    .innerJoin(contacts, eq(contacts.id, handoffs.contactId))
    .where(and(eq(handoffs.stato, stato)))
    .orderBy(desc(handoffs.createdAt))
    .limit(300);
  res.json(
    rows.map((r) => ({
      ...r.handoff,
      tenantNome: r.tenantNome,
      contactNome: r.contactNome,
      waPhone: r.waPhone,
      finestraAperta: isWithinWindow(r.lastInboundAt),
    })),
  );
});
