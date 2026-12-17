import { and, desc, eq, gt, sql } from "drizzle-orm";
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
import { sendText, type HumanReply, type InboundMessage } from "./kapso.js";
import { notifyOwner } from "./notify.js";
import { fallbackReply } from "./prompt.js";
import { isWithinWindow, WINDOW_MS } from "./window.js";

const HISTORY_LIMIT = 16;
const STAFF_MIN_SECONDI = 15;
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

  const scheda = schedaSchema.parse(tenant.scheda);
  const attesaMs = scheda.modalitaRisposta === "dopo_staff" ? scheda.attesaMinuti * 60_000 : 0;
  // Prima lo staff: l'attesa avviene fuori dalla coda, così i messaggi ravvicinati non sommano i ritardi.
  return async () => {
    if (attesaMs) await new Promise((r) => setTimeout(r, attesaMs));
    await enqueue(contact.id, () => respond(tenant, contact.id, msg, inboundId));
  };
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
  const [newer] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.contactId, contactId), eq(messages.direction, "in"), gt(messages.id, inboundId)))
    .limit(1);
  return newer ? "è arrivato un messaggio più recente" : null;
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

  const result = await decide(
    {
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

async function openHandoff(tenant: Tenant, contact: Contact, motivo: string, ultimoMessaggio: string): Promise<void> {
  await db.update(contacts).set({ botPaused: true }).where(eq(contacts.id, contact.id));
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
    "L'assistente resta in pausa su questa conversazione finché non lo riattivi dal pannello.",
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
}

export async function resumeBot(contactId: number): Promise<void> {
  await db.update(contacts).set({ botPaused: false }).where(eq(contacts.id, contactId));
  await db
    .update(handoffs)
    .set({ stato: "chiuso", closedAt: new Date() })
    .where(and(eq(handoffs.contactId, contactId), eq(handoffs.stato, "aperto")));
}
