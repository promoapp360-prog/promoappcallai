import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "./db.js";
import {
  categoryTemplates,
  contacts,
  handoffs,
  leads,
  messages,
  schedaSchema,
  tenants,
  type Contact,
  type Tenant,
} from "../shared/schema.js";
import { decide, type Turn } from "./brain.js";
import { markReadTyping, sendText, type HumanReply, type InboundMessage } from "./kapso.js";
import { notifyOwner } from "./notify.js";
import { fallbackReply } from "./prompt.js";
import { isWithinWindow, WINDOW_MS } from "./window.js";

const HISTORY_LIMIT = 16;
const STAFF_MIN_SECONDI = 5;
// Se lo staff ha scritto in quella chat negli ultimi minuti, la sta seguendo lui: l'assistente non interviene.
const STAFF_ATTIVO_MINUTI = 30;
// Al riavvio si riprendono i messaggi rimasti senza risposta più recenti di così.
const RIPRESA_MINUTI = 60;
// Cliente già seguito: l'assistente tace finché lo staff non risponde e per 3 ore dall'ultimo messaggio dello staff.
const GIA_CLIENTE_ORE = 24;
const GIA_CLIENTE_DOPO_STAFF_ORE = 3;
const TESTO_NON_LETTO =
  "Al momento riesco a leggere solo messaggi scritti. Puoi scrivermi la tua domanda in un messaggio di testo?";

// Elabora i messaggi dello stesso cliente uno alla volta, nell'ordine di arrivo.
const queues = new Map<number, Promise<void>>();
function enqueue(contactId: number, job: () => Promise<void>): Promise<void> {
  const prev = queues.get(contactId) ?? Promise.resolve();
  const next = prev.then(job, job).finally(() => {
    if (queues.get(contactId) === next) queues.delete(contactId);
  });
  queues.set(contactId, next);
  return next;
}

/**
 * Registra il messaggio in arrivo. Restituisce il lavoro da fare dopo aver risposto 200 a Kapso,
 * oppure null se il messaggio è un doppione o non appartiene a nessun cliente attivo.
 */
export async function acceptInbound(msg: InboundMessage): Promise<(() => Promise<void>) | null> {
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(and(eq(tenants.kapsoPhoneNumberId, msg.phoneNumberId), eq(tenants.attivo, true)))
    .limit(1);
  if (!tenant) {
    console.warn(`[inbound] nessun cliente attivo per phone_number_id ${msg.phoneNumberId}`);
    return null;
  }

  const now = new Date();
  const [contact] = await db
    .insert(contacts)
    .values({ tenantId: tenant.id, waPhone: msg.from, nome: msg.contactName, lastInboundAt: now })
    .onConflictDoUpdate({
      target: [contacts.tenantId, contacts.waPhone],
      set: {
        lastInboundAt: now,
        nome: sql`CASE WHEN ${contacts.nome} = '' THEN ${msg.contactName} ELSE ${contacts.nome} END`,
      },
    })
    .returning();

  const inserted = await db
    .insert(messages)
    .values({
      tenantId: tenant.id,
      contactId: contact.id,
      direction: "in",
      body: msg.text || `[messaggio di tipo ${msg.type}]`,
      kapsoMessageId: msg.messageId,
      meta: { type: msg.type },
    })
    .onConflictDoNothing({ target: messages.kapsoMessageId })
    .returning({ id: messages.id });
  if (!inserted.length) return null; // già ricevuto: Kapso ha ripetuto l'invio
  const inboundId = inserted[0].id;

  return () => scheduleReply(tenant, contact.id, msg, inboundId, new Date());
}

/** Attende i minuti previsti dalla scheda (contati dall'arrivo del messaggio) e poi risponde. */
async function scheduleReply(
  tenant: Tenant,
  contactId: number,
  msg: InboundMessage,
  inboundId: number,
  arrivedAt: Date,
): Promise<void> {
  const scheda = schedaSchema.parse(tenant.scheda);
  const attesaMs = scheda.modalitaRisposta === "dopo_staff" ? scheda.attesaSecondi * 1000 : 0;
  const restaMs = arrivedAt.getTime() + attesaMs - Date.now();
  // Prima lo staff: l'attesa avviene fuori dalla coda, così i messaggi ravvicinati non sommano i ritardi.
  if (restaMs > 0) await new Promise((r) => setTimeout(r, restaMs));
  await enqueue(contactId, () => respond(tenant, contactId, msg, inboundId));
}

/**
 * Dopo un riavvio (es. una nuova pubblicazione) le attese in corso si perdono:
 * riprende l'ultimo messaggio di ogni cliente rimasto senza nessuna risposta dopo di sé.
 */
export async function resumePendingReplies(): Promise<number> {
  const since = new Date(Date.now() - RIPRESA_MINUTI * 60_000);
  const rows = await db.execute<{ id: number; contact_id: number; tenant_id: number; body: string; created_at: Date; type: string | null }>(sql`
    SELECT DISTINCT ON (m.contact_id) m.id, m.contact_id, m.tenant_id, m.body, m.created_at, m.meta->>'type' AS type
    FROM messages m
    JOIN contacts c ON c.id = m.contact_id AND c.bot_paused = false
    JOIN tenants t ON t.id = m.tenant_id AND t.attivo = true
    WHERE m.direction = 'in' AND m.created_at > ${since}
    ORDER BY m.contact_id, m.id DESC`);
  let ripresi = 0;
  for (const r of rows.rows) {
    const [after] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.contactId, r.contact_id), eq(messages.direction, "out"), gt(messages.id, r.id)))
      .limit(1);
    if (after) continue;
    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, r.tenant_id)).limit(1);
    const [contact] = await db.select().from(contacts).where(eq(contacts.id, r.contact_id)).limit(1);
    if (!tenant?.kapsoPhoneNumberId || !contact) continue;
    const type = r.type ?? "text";
    const msg: InboundMessage = {
      messageId: "",
      phoneNumberId: tenant.kapsoPhoneNumberId,
      from: contact.waPhone,
      contactName: contact.nome,
      text: r.body.startsWith("[messaggio di tipo") ? "" : r.body,
      type,
    };
    ripresi++;
    void scheduleReply(tenant, r.contact_id, msg, r.id, new Date(r.created_at)).catch((e) =>
      console.error("[ripresa] errore:", String(e).slice(0, 300)),
    );
  }
  if (ripresi) console.log(`[ripresa] messaggi senza risposta ripresi dopo il riavvio: ${ripresi}`);
  return ripresi;
}

/**
 * Registra un messaggio inviato dall'app WhatsApp Business (a mano o automatico).
 * In modalità "dopo_staff" serve a capire se lo staff ha già risposto (vedi staffOrNewerMessage).
 */
export async function recordHumanReply(reply: HumanReply): Promise<boolean> {
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.kapsoPhoneNumberId, reply.phoneNumberId))
    .limit(1);
  if (!tenant) return false;
  const [contact] = await db
    .insert(contacts)
    .values({ tenantId: tenant.id, waPhone: reply.to })
    .onConflictDoUpdate({ target: [contacts.tenantId, contacts.waPhone], set: { waPhone: reply.to } })
    .returning();
  const inserted = await db
    .insert(messages)
    .values({
      tenantId: tenant.id,
      contactId: contact.id,
      direction: "out",
      body: reply.text,
      kapsoMessageId: reply.messageId,
      meta: { origin: "business_app", autore: "persona" },
      createdAt: reply.sentAt,
    })
    .onConflictDoNothing({ target: messages.kapsoMessageId })
    .returning({ id: messages.id });
  if (inserted.length) await chiudiPassaggi(contact.id, reply.sentAt);
  return inserted.length > 0;
}

/**
 * Modalità "dopo_staff": dopo l'attesa, l'assistente risponde solo se
 * - nessuno dello staff ha scritto al cliente dopo questo messaggio (dall'app o dal pannello);
 * - il cliente non ha mandato altri messaggi nel frattempo (risponderà all'ultimo, con tutto lo storico).
 */
async function staffOrNewerMessage(contactId: number, inboundId: number): Promise<string | null> {
  const [inbound] = await db
    .select({ at: messages.createdAt })
    .from(messages)
    .where(eq(messages.id, inboundId))
    .limit(1);
  if (!inbound) return "messaggio non trovato";
  // I messaggi automatici dell'app WhatsApp Business (benvenuto, assenza) partono entro pochi secondi:
  // conta come risposta dello staff solo un messaggio inviato almeno STAFF_MIN_SECONDI dopo quello del cliente.
  const dopo = new Date(inbound.at.getTime() + STAFF_MIN_SECONDI * 1000);
  const [staff] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.contactId, contactId),
        eq(messages.direction, "out"),
        gt(messages.createdAt, dopo),
        sql`(${messages.meta}->>'origin' = 'business_app' OR ${messages.meta}->>'manuale' = 'true')`,
      ),
    )
    .limit(1);
  if (staff) return "ha risposto lo staff";
  // Chat già seguita dallo staff poco prima (esclusi i messaggi automatici attorno a quello del cliente).
  const [attivo] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.contactId, contactId),
        eq(messages.direction, "out"),
        gt(messages.createdAt, new Date(inbound.at.getTime() - STAFF_ATTIVO_MINUTI * 60_000)),
        sql`${messages.createdAt} < ${new Date(inbound.at.getTime() - STAFF_MIN_SECONDI * 1000)}`,
        sql`(${messages.meta}->>'origin' = 'business_app' OR ${messages.meta}->>'manuale' = 'true')`,
      ),
    )
    .limit(1);
  if (attivo) return `lo staff segue questa chat (ha scritto negli ultimi ${STAFF_ATTIVO_MINUTI} minuti)`;
  const attesa = await attesaPersona(contactId, inbound.at);
  if (attesa) return attesa;
  const [newer] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.contactId, contactId), eq(messages.direction, "in"), gt(messages.id, inboundId)))
    .limit(1);
  return newer ? "è arrivato un messaggio più recente" : null;
}

/**
 * Dopo "cliente_esistente" l'assistente si fa da parte da solo, senza pause da togliere a mano:
 * tace finché lo staff non risponde e, dopo, per qualche ora dall'ultimo messaggio dello staff.
 */
export async function attesaPersona(contactId: number, at: Date): Promise<string | null> {
  const [segnale] = await db
    .select({ at: messages.createdAt })
    .from(messages)
    .where(
      and(
        eq(messages.contactId, contactId),
        eq(messages.direction, "out"),
        gt(messages.createdAt, new Date(at.getTime() - GIA_CLIENTE_ORE * 3600_000)),
        sql`${messages.meta}->>'azione' = 'cliente_esistente'`,
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(1);
  if (!segnale) return null;
  const [ultimoStaff] = await db
    .select({ at: messages.createdAt })
    .from(messages)
    .where(
      and(
        eq(messages.contactId, contactId),
        eq(messages.direction, "out"),
        gt(messages.createdAt, segnale.at),
        sql`(${messages.meta}->>'origin' = 'business_app' OR ${messages.meta}->>'manuale' = 'true')`,
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(1);
  if (!ultimoStaff) return "cliente già seguito: aspetta la risposta dello staff";
  if (at.getTime() - ultimoStaff.at.getTime() < GIA_CLIENTE_DOPO_STAFF_ORE * 3600_000) {
    return `cliente già seguito: lo staff ha risposto da meno di ${GIA_CLIENTE_DOPO_STAFF_ORE} ore`;
  }
  return null;
}

async function respond(tenant: Tenant, contactId: number, msg: InboundMessage, inboundId: number): Promise<void> {
  const [contact] = await db.select().from(contacts).where(eq(contacts.id, contactId)).limit(1);
  if (!contact || contact.botPaused) return; // una persona ha preso la conversazione
  if (!isWithinWindow(contact.lastInboundAt)) return;
  if (schedaSchema.parse(tenant.scheda).modalitaRisposta === "dopo_staff") {
    const motivo = await staffOrNewerMessage(contact.id, inboundId);
    if (motivo) {
      console.log(`[inbound] l'assistente non risponde (contatto ${contact.id}): ${motivo}`);
      return;
    }
  }

  const scheda = schedaSchema.parse(tenant.scheda);

  // L'assistente risponderà: il cliente vede subito le spunte blu e "sta scrivendo…".
  if (tenant.kapsoPhoneNumberId) void markReadTyping(tenant.kapsoPhoneNumberId, msg.messageId);

  if (!msg.text.trim()) {
    await deliver(tenant, contact, TESTO_NON_LETTO, { azione: "testo_non_letto" });
    return;
  }

  const [categoria] = await db
    .select()
    .from(categoryTemplates)
    .where(eq(categoryTemplates.key, tenant.categoria))
    .limit(1);

  const since = new Date(Date.now() - WINDOW_MS);
  const history = await db
    .select({ direction: messages.direction, body: messages.body })
    .from(messages)
    .where(and(eq(messages.contactId, contact.id), gt(messages.createdAt, since)))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(HISTORY_LIMIT);
  const turns: Turn[] = history
    .reverse()
    .map((m) => ({ role: m.direction === "in" ? "user" : "assistant", text: m.body }));

  // Lo staff ha già scritto a questo numero prima degli ultimi 30 minuti: probabilmente non è un cliente nuovo.
  const [vecchioStaff] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.contactId, contact.id),
        eq(messages.direction, "out"),
        lt(messages.createdAt, new Date(Date.now() - STAFF_ATTIVO_MINUTI * 60 * 1000)),
        sql`(${messages.meta}->>'origin' = 'business_app' or ${messages.meta}->>'manuale' = 'true')`,
      ),
    )
    .limit(1);

  const result = await decide(
    {
      giaSeguito: Boolean(vecchioStaff),
      nomeAttivita: tenant.nome,
      categoria: categoria?.nome ?? tenant.categoria,
      istruzioniCategoria: categoria?.istruzioni ?? "",
      scheda,
    },
    turns,
  );

  if (!result.ok || !result.decision) {
    await deliver(tenant, contact, fallbackReply(scheda), { ...result.meta, azione: "passa_a_persona" });
    await openHandoff(tenant, contact, "L'assistente non ha potuto rispondere a questo messaggio.", msg.text);
    return;
  }

  const d = result.decision;
  await deliver(tenant, contact, d.risposta, result.meta);

  if (d.azione === "raccogli_contatto") {
    await saveLead(tenant, contact, {
      nome: d.contatto?.nome || contact.nome,
      attivita: d.contatto?.attivita ?? "",
      telefono: d.contatto?.telefono || contact.waPhone,
      note: d.motivo ?? "",
    });
  } else if (d.azione === "passa_a_persona") {
    await openHandoff(tenant, contact, d.motivo ?? "Richiesta passata a una persona.", msg.text);
  } else if (d.azione === "cliente_esistente") {
    // Persona già seguita: l'assistente si fa da parte da solo (vedi attesaPersona), nessuna pausa manuale.
    await openHandoff(tenant, contact, `Già cliente o in contatto con voi: ${d.motivo ?? "vuole parlare con una persona"}`, msg.text, true);
  }
}

/** Invia e registra una risposta. Rispetta la finestra delle 24 ore. */
async function deliver(
  tenant: Tenant,
  contact: Contact,
  text: string,
  meta: Record<string, unknown>,
): Promise<boolean> {
  if (!tenant.kapsoPhoneNumberId || !isWithinWindow(contact.lastInboundAt)) return false;

  const [prevOut] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.contactId, contact.id), eq(messages.direction, "out")))
    .limit(1);
  const firma = schedaSchema.parse(tenant.scheda).firma.trim();
  const body = !prevOut && firma ? `${text.trim()}\n\n— ${firma}` : text.trim();

  let kapsoId: string | null = null;
  let error: string | undefined;
  try {
    kapsoId = await sendText(tenant.kapsoPhoneNumberId, contact.waPhone, body);
  } catch (e) {
    error = String(e).slice(0, 300);
    console.error("[deliver]", error);
  }
  await db.insert(messages).values({
    tenantId: tenant.id,
    contactId: contact.id,
    direction: "out",
    body,
    kapsoMessageId: kapsoId,
    meta: { ...meta, ...(error ? { send_error: error } : {}) },
  });
  return !error;
}

async function saveLead(
  tenant: Tenant,
  contact: Contact,
  data: { nome: string; attivita: string; telefono: string; note: string },
): Promise<void> {
  // Un solo contatto "nuovo" per cliente: se esiste già, si aggiorna.
  const [existing] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.contactId, contact.id), eq(leads.stato, "nuovo")))
    .limit(1);
  if (existing) {
    await db
      .update(leads)
      .set({
        nome: data.nome || existing.nome,
        attivita: data.attivita || existing.attivita,
        telefono: data.telefono || existing.telefono,
        note: data.note || existing.note,
      })
      .where(eq(leads.id, existing.id));
    return;
  }
  await db.insert(leads).values({ tenantId: tenant.id, contactId: contact.id, ...data });
  await notifyOwner(tenant.notifyEmail, `Nuovo contatto da WhatsApp – ${tenant.nome}`, [
    `Una persona ha lasciato i suoi dati all'assistente di ${tenant.nome}.`,
    "",
    `Nome: ${data.nome || "-"}`,
    `Attività: ${data.attivita || "-"}`,
    `Telefono: ${data.telefono || "-"}`,
    `Note: ${data.note || "-"}`,
  ]);
}

async function openHandoff(
  tenant: Tenant,
  contact: Contact,
  motivo: string,
  ultimoMessaggio: string,
  giaCliente = false,
): Promise<void> {
  // "Subito" (numero solo dell'assistente): resta in pausa finché lo staff non lo riattiva dal pannello.
  // "Prima lo staff": continua a rispondere alle altre domande; quando lo staff scrive in chat si fa da parte da solo.
  const pausa = schedaSchema.parse(tenant.scheda).modalitaRisposta === "subito";
  if (pausa) await db.update(contacts).set({ botPaused: true }).where(eq(contacts.id, contact.id));
  const [open] = await db
    .select({ id: handoffs.id })
    .from(handoffs)
    .where(and(eq(handoffs.contactId, contact.id), eq(handoffs.stato, "aperto")))
    .limit(1);
  if (open) return;
  await db.insert(handoffs).values({ tenantId: tenant.id, contactId: contact.id, motivo });
  const scade = contact.lastInboundAt ? new Date(contact.lastInboundAt.getTime() + WINDOW_MS) : null;
  await notifyOwner(tenant.notifyEmail, `Serve una persona – ${tenant.nome}`, [
    `L'assistente ha passato una conversazione a una persona.`,
    "",
    `Cliente: ${contact.nome || "-"} (${contact.waPhone})`,
    `Motivo: ${motivo}`,
    `Ultimo messaggio: ${ultimoMessaggio.slice(0, 500) || "-"}`,
    scade
      ? `Puoi rispondere dal pannello fino al ${scade.toLocaleString("it-IT", { timeZone: "Europe/Rome" })}.`
      : "",
    pausa
      ? "L'assistente resta in pausa su questa conversazione finché non lo riattivi dal pannello."
      : giaCliente
        ? "È una persona già seguita: l'assistente non risponde più in questa chat finché non scrivi tu, e per 3 ore dal tuo ultimo messaggio. Non devi fare nulla nel pannello."
        : "L'assistente continua a rispondere alle altre domande; quando scrivi tu in questa chat si fa da parte per 30 minuti. Il passaggio si chiude da solo quando rispondi.",
  ]);
}

// ---------- Azioni dal pannello ----------

export class WindowClosedError extends Error {}

export async function sendManualReply(contactId: number, text: string): Promise<void> {
  const [row] = await db
    .select({ contact: contacts, tenant: tenants })
    .from(contacts)
    .innerJoin(tenants, eq(tenants.id, contacts.tenantId))
    .where(eq(contacts.id, contactId))
    .limit(1);
  if (!row) throw new Error("Conversazione non trovata");
  if (!isWithinWindow(row.contact.lastInboundAt)) {
    throw new WindowClosedError("Sono passate più di 24 ore dall'ultimo messaggio del cliente: WhatsApp non permette di rispondere.");
  }
  const ok = await deliver(row.tenant, row.contact, text, { manuale: true });
  if (!ok) throw new Error("Invio non riuscito: controlla il registro.");
  await chiudiPassaggi(contactId, new Date());
}

/** Lo staff ha risposto: i passaggi aperti prima di questa risposta risultano gestiti, senza clic. */
async function chiudiPassaggi(contactId: number, at: Date): Promise<void> {
  await db
    .update(handoffs)
    .set({ stato: "chiuso", closedAt: at })
    .where(and(eq(handoffs.contactId, contactId), eq(handoffs.stato, "aperto"), lt(handoffs.createdAt, at)));
}

export async function resumeBot(contactId: number): Promise<void> {
  await db.update(contacts).set({ botPaused: false }).where(eq(contacts.id, contactId));
  await db
    .update(handoffs)
    .set({ stato: "chiuso", closedAt: new Date() })
    .where(and(eq(handoffs.contactId, contactId), eq(handoffs.stato, "aperto")));
}
