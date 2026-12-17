import { and, asc, eq, gte, isNull, lt, lte } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db.js";
import { faqSchema, handoffs, messages, proposte, schedaSchema, tenants, type Message } from "../shared/schema.js";
import { structured } from "./brain.js";

/*
 * "L'assistente propone, voi approvate".
 * Quando l'assistente passa una domanda a una persona e lo staff risponde, una volta all'ora
 * si legge quello scambio e si propongono domande frequenti nuove. Entrano nella scheda solo
 * dopo l'approvazione dal pannello. Si leggono solo le chat con un passaggio a una persona:
 * le chat personali dello staff non vengono mai analizzate.
 */

const ATTESA_MIN = 20; // lo scambio con lo staff deve essere finito da almeno 20 minuti
const MAX_GIORNI = 7; // oltre, il passaggio si considera chiuso senza proposte
const MAX_PER_GIRO = 5;

const isStaff = (m: Pick<Message, "direction" | "meta">) =>
  m.direction === "out" && (m.meta?.origin === "business_app" || m.meta?.manuale === true);

export function ruolo(m: Pick<Message, "direction" | "meta">): "CLIENTE" | "STAFF" | "ASSISTENTE" {
  if (m.direction === "in") return "CLIENTE";
  return isStaff(m) ? "STAFF" : "ASSISTENTE";
}

const proposteSchema = z.object({
  proposte: z.array(
    z.object({
      domanda: z.string(),
      risposta: z.string(),
      nota: z.string(),
    }),
  ),
});

const SYSTEM = `Analizzi una conversazione WhatsApp tra un cliente, l'assistente virtuale di un'attività e lo staff dell'attività.
L'assistente non sapeva rispondere e ha passato la domanda allo staff. Il tuo compito: ricavare dalle risposte dello STAFF
da 0 a 3 domande frequenti che l'assistente potrà usare in futuro con TUTTI i clienti.

Regole:
- Usa solo informazioni scritte dallo STAFF. Non inventare nulla e non usare risposte dell'ASSISTENTE.
- La domanda è generica (come la farebbe chiunque), la risposta è scritta a nome dell'attività, breve, in italiano.
- Togli nomi di clienti, numeri di telefono, indirizzi privati, date e dettagli del singolo caso.
- Non proporre nulla se la risposta vale solo per quel cliente, se è una battuta, un saluto, una conversazione personale,
  o se è già coperta dalle domande frequenti esistenti con lo stesso contenuto.
- In "nota" scrivi in una frase cosa deve verificare il titolare (es. "prezzo detto una sola volta: confermalo",
  "sembra uno sconto per un caso particolare"). Lascia vuoto se non c'è nulla da verificare.
- Se non c'è niente di utile, restituisci un elenco vuoto.`;

export async function processHandoffs(): Promise<number> {
  const ora = Date.now();
  const limite = new Date(ora - MAX_GIORNI * 24 * 60 * 60 * 1000);
  // I passaggi troppo vecchi si chiudono senza analisi.
  await db
    .update(handoffs)
    .set({ analizzatoAt: new Date() })
    .where(and(isNull(handoffs.analizzatoAt), lt(handoffs.createdAt, limite)));

  const daLeggere = await db
    .select()
    .from(handoffs)
    .where(and(isNull(handoffs.analizzatoAt), lte(handoffs.createdAt, new Date(ora - ATTESA_MIN * 60 * 1000))))
    .orderBy(asc(handoffs.createdAt))
    .limit(MAX_PER_GIRO);

  let create = 0;
  for (const h of daLeggere) {
    const msgs = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.contactId, h.contactId),
          gte(messages.createdAt, new Date(h.createdAt.getTime() - 2 * 60 * 60 * 1000)),
          lte(messages.createdAt, new Date(h.createdAt.getTime() + 24 * 60 * 60 * 1000)),
        ),
      )
      .orderBy(asc(messages.createdAt), asc(messages.id))
      .limit(60);
    const staff = msgs.filter((m) => isStaff(m) && m.createdAt >= h.createdAt);
    const ultimo = staff[staff.length - 1];
    const vecchio = ora - h.createdAt.getTime() > 24 * 60 * 60 * 1000;
    if (!ultimo) {
      if (vecchio) await segnaLetto(h.id); // nessuno ha risposto: niente da imparare
      continue;
    }
    if (ora - ultimo.createdAt.getTime() < ATTESA_MIN * 60 * 1000) continue; // lo staff sta ancora scrivendo

    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, h.tenantId)).limit(1);
    if (!tenant) {
      await segnaLetto(h.id);
      continue;
    }
    const scheda = schedaSchema.parse(tenant.scheda);
    const faq = scheda.faq.map((f) => `D: ${f.domanda}\nR: ${f.risposta}`).join("\n\n") || "(nessuna)";
    const testo = msgs.map((m) => `${ruolo(m)}: ${m.body.slice(0, 800)}`).join("\n");
    const out = await structured(
      SYSTEM,
      `ATTIVITÀ: ${tenant.nome}\n\nDOMANDE FREQUENTI GIÀ PRESENTI:\n${faq}\n\nMOTIVO DEL PASSAGGIO: ${h.motivo}\n\nCONVERSAZIONE:\n${testo}`,
      proposteSchema,
    );
    if (!out) continue; // riprova al prossimo giro
    const esempio = [...msgs].reverse().find((m) => m.direction === "in" && m.createdAt <= h.createdAt)?.body ?? "";
    for (const p of out.proposte.slice(0, 3)) {
      const valida = faqSchema.safeParse(p);
      if (!valida.success) continue;
      await db.insert(proposte).values({
        tenantId: h.tenantId,
        handoffId: h.id,
        domanda: valida.data.domanda.slice(0, 500),
        risposta: valida.data.risposta.slice(0, 2000),
        nota: p.nota.trim().slice(0, 500),
        esempio: esempio.slice(0, 300),
      });
      create++;
    }
    await segnaLetto(h.id);
  }
  if (create) console.log(`[imparare] nuove proposte da approvare: ${create}`);
  return create;
}

async function segnaLetto(handoffId: number) {
  await db.update(handoffs).set({ analizzatoAt: new Date() }).where(eq(handoffs.id, handoffId));
}

/** Approva una proposta: la aggiunge alle domande frequenti della scheda. */
export async function approvaProposta(id: number, testo: { domanda: string; risposta: string }) {
  const faq = faqSchema.parse(testo);
  const [p] = await db.select().from(proposte).where(eq(proposte.id, id)).limit(1);
  if (!p) return null;
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, p.tenantId)).limit(1);
  if (!tenant) return null;
  const scheda = schedaSchema.parse(tenant.scheda);
  scheda.faq.push(faq);
  await db.update(tenants).set({ scheda, updatedAt: new Date() }).where(eq(tenants.id, tenant.id));
  const [row] = await db
    .update(proposte)
    .set({ ...faq, stato: "approvata" })
    .where(eq(proposte.id, id))
    .returning();
  return row;
}
