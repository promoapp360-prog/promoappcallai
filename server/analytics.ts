import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db.js";
import { schedaSchema, settings, tenants } from "../shared/schema.js";
import { structured } from "./brain.js";
import { eq } from "drizzle-orm";

// Prezzi in dollari per milione di token (input, output, lettura cache). Stima: il conto vero è nella console Anthropic.
const PREZZI: Record<string, [number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2],
  "claude-sonnet-5-5": [2, 10, 0.1],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
};

export function costoStimato(model: string, input: number, output: number, cache: number): number {
  const key = Object.keys(PREZZI).find((k) => model.startsWith(k));
  const [pi, po, pc] = PREZZI[key ?? "claude-opus-5-5"];
  return (input * pi + output * po + cache * pc) / 1_000_000;
}

// Messaggi dell'assistente: hanno l'azione decisa o il modello usato. Staff: app WhatsApp o pannello.
const BOT = sql`(m.direction = 'out' and (m.meta ? 'azione' or m.meta ? 'model'))`;
const STAFF = sql`(m.direction = 'out' and (m.meta->>'origin' = 'business_app' or m.meta->>'manuale' = 'true'))`;

const rows = <T>(r: { rows: unknown[] }) => r.rows as T[];

export async function computeStats(tenantId: number, giorni: number) {
  const dal = new Date(Date.now() - giorni * 24 * 60 * 60 * 1000);
  const q = (frag: ReturnType<typeof sql>) => db.execute(frag);

  const [base] = rows<Record<string, number>>(
    await q(sql`
      select
        count(*) filter (where m.direction = 'in')::int as ricevuti,
        count(distinct m.contact_id) filter (where m.direction = 'in')::int as conversazioni,
        count(*) filter (where ${BOT})::int as risposte_assistente,
        count(*) filter (where ${STAFF})::int as risposte_staff,
        count(*) filter (where m.meta ? 'send_error')::int as errori_invio,
        count(*) filter (where m.meta ? 'error')::int as errori_ai,
        count(distinct m.contact_id) filter (where ${BOT})::int as conversazioni_assistente
      from messages m where m.tenant_id = ${tenantId} and m.created_at >= ${dal}`),
  );

  const azioni = rows<{ azione: string; n: number }>(
    await q(sql`select m.meta->>'azione' as azione, count(*)::int as n from messages m
      where m.tenant_id = ${tenantId} and m.created_at >= ${dal} and ${BOT} group by 1 order by 2 desc`),
  );

  const [tempi] = rows<{ mediana: number | null; p90: number | null }>(
    await q(sql`
      select percentile_cont(0.5) within group (order by s) as mediana,
             percentile_cont(0.9) within group (order by s) as p90
      from (
        select extract(epoch from m.created_at - (
          select max(i.created_at) from messages i
          where i.contact_id = m.contact_id and i.direction = 'in' and i.created_at <= m.created_at
        )) as s
        from messages m where m.tenant_id = ${tenantId} and m.created_at >= ${dal} and ${BOT}
      ) t where s is not null and s < 3600`),
  );

  const [passaggi] = rows<{ n: number; contatti: number; aperti: number }>(
    await q(sql`select count(*)::int as n, count(distinct contact_id)::int as contatti,
      count(*) filter (where stato = 'aperto')::int as aperti
      from handoffs where tenant_id = ${tenantId} and created_at >= ${dal}`),
  );
  const motivi = rows<{ motivo: string; data: string }>(
    await q(sql`select motivo, to_char(created_at at time zone 'Europe/Rome', 'DD/MM/YYYY') as data from handoffs where tenant_id = ${tenantId} and created_at >= ${dal}
      order by created_at desc limit 15`),
  );

  const [lead] = rows<{ n: number; nuovi: number; contattati: number; chiusi: number }>(
    await q(sql`select count(*)::int as n,
      count(*) filter (where stato = 'nuovo')::int as nuovi,
      count(*) filter (where stato = 'contattato')::int as contattati,
      count(*) filter (where stato = 'chiuso')::int as chiusi
      from leads where tenant_id = ${tenantId} and created_at >= ${dal}`),
  );
  const [nuoviClienti] = rows<{ n: number }>(
    await q(sql`select count(*)::int as n from contacts where tenant_id = ${tenantId} and created_at >= ${dal}`),
  );

  const ore = rows<{ ora: number; n: number }>(
    await q(sql`select extract(hour from m.created_at at time zone 'Europe/Rome')::int as ora, count(*)::int as n
      from messages m where m.tenant_id = ${tenantId} and m.created_at >= ${dal} and m.direction = 'in' group by 1`),
  );
  const perOra = Array.from({ length: 24 }, (_, h) => ore.find((o) => o.ora === h)?.n ?? 0);

  const perGiorno = rows<{ giorno: string; ricevuti: number; assistente: number }>(
    await q(sql`select to_char(m.created_at at time zone 'Europe/Rome', 'YYYY-MM-DD') as giorno,
      count(*) filter (where m.direction = 'in')::int as ricevuti,
      count(*) filter (where ${BOT})::int as assistente
      from messages m where m.tenant_id = ${tenantId} and m.created_at >= ${dal} group by 1 order by 1`),
  );

  const token = rows<{ model: string; input: number; output: number; cache: number; n: number }>(
    await q(sql`select coalesce(m.meta->>'model', '') as model,
      coalesce(sum((m.meta->>'input_tokens')::int), 0)::int as input,
      coalesce(sum((m.meta->>'output_tokens')::int), 0)::int as output,
      coalesce(sum((m.meta->>'cache_read_tokens')::int), 0)::int as cache,
      count(*)::int as n
      from messages m where m.tenant_id = ${tenantId} and m.created_at >= ${dal} and m.meta ? 'input_tokens' group by 1`),
  );
  const costoAI = token.reduce((s, t) => s + costoStimato(t.model, t.input, t.output, t.cache), 0);
  const risposteAI = token.reduce((s, t) => s + t.n, 0);

  const [prop] = rows<{ attesa: number; approvate: number }>(
    await q(sql`select count(*) filter (where stato = 'proposta')::int as attesa,
      count(*) filter (where stato = 'approvata')::int as approvate from proposte where tenant_id = ${tenantId}`),
  );

  const convAss = base.conversazioni_assistente || 0;
  return {
    giorni,
    dal: dal.toISOString(),
    messaggiRicevuti: base.ricevuti,
    conversazioni: base.conversazioni,
    nuoviClienti: nuoviClienti.n,
    risposteAssistente: base.risposte_assistente,
    risposteStaff: base.risposte_staff,
    // Conversazioni seguite dall'assistente chiuse senza bisogno di una persona
    risolteDaSola: convAss ? Math.max(0, Math.round(((convAss - passaggi.contatti) / convAss) * 100)) : null,
    tempoRispostaSecondi: { mediana: tempi?.mediana ?? null, p90: tempi?.p90 ?? null },
    azioni: Object.fromEntries(azioni.map((a) => [a.azione ?? "altro", a.n])),
    contattiRaccolti: lead,
    passaggi: { ...passaggi, motivi },
    errori: { invio: base.errori_invio, ai: base.errori_ai },
    perOra,
    perGiorno,
    costi: {
      aiDollari: Math.round(costoAI * 100) / 100,
      perRisposta: risposteAI ? Math.round((costoAI / risposteAI) * 10000) / 10000 : 0,
      token,
    },
    proposte: prop,
  };
}

export type Stats = Awaited<ReturnType<typeof computeStats>>;

const reportSchema = z.object({
  sintesi: z.string(),
  commerciale: z.array(z.string()),
  costi: z.array(z.string()),
  problemi: z.array(z.string()),
  previsioni: z.array(z.string()),
  azioni: z.array(z.string()),
  messaggioPerIlCliente: z.string(),
});
export type ReportAI = z.infer<typeof reportSchema> & { creatoIl: string; giorni: number };

const SYSTEM_REPORT = `Sei un consulente che analizza l'assistente WhatsApp di una piccola attività italiana.
Ricevi numeri di un periodo, i motivi per cui l'assistente ha passato domande a una persona e un campione di domande dei clienti.
Scrivi in italiano semplice, frasi brevi, senza termini tecnici, senza nominare piattaforme o modelli.
- sintesi: 2-3 frasi su come è andato il periodo.
- commerciale: cosa dicono i numeri su richieste, contatti raccolti e interesse dei clienti (max 4 punti).
- costi: lettura dei costi del periodo e costo per conversazione, in modo comprensibile (max 3 punti). I costi sono stime in dollari.
- problemi: errori o punti deboli concreti visti nei dati, es. domande ricorrenti senza risposta (max 4 punti).
- previsioni: cosa è probabile che succeda se non si interviene, basato solo sui dati (max 3 punti).
- azioni: cose precise da fare, es. "aggiungi alla scheda il prezzo di X" (max 5 punti).
- messaggioPerIlCliente: 3-4 frasi da girare al titolare dell'attività, positive ma oneste, che mostrino il lavoro fatto.
Basati solo sui dati forniti. Se i dati sono pochi, dillo.`;

export async function generaReport(tenantId: number, giorni: number): Promise<ReportAI | null> {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) return null;
  const stats = await computeStats(tenantId, giorni);
  const dal = new Date(Date.now() - giorni * 24 * 60 * 60 * 1000);
  const domande = rows<{ body: string }>(
    await db.execute(sql`select body from messages where tenant_id = ${tenantId} and direction = 'in'
      and created_at >= ${dal} and length(body) between 3 and 400 order by created_at desc limit 60`),
  );
  const scheda = schedaSchema.parse(tenant.scheda);
  const input = {
    attivita: tenant.nome,
    categoria: tenant.categoria,
    servizi: scheda.servizi.map((s) => `${s.nome}${s.prezzo ? ` (${s.prezzo})` : ""}`),
    domandeFrequentiInScheda: scheda.faq.length,
    numeri: { ...stats, perGiorno: undefined, passaggi: { ...stats.passaggi, motivi: undefined } },
    motiviPassaggi: stats.passaggi.motivi.map((m) => m.motivo),
    domandeClienti: domande.map((d) => d.body.replace(/\+?\d[\d\s]{7,}/g, "[numero]")),
  };
  const out = await structured(SYSTEM_REPORT, JSON.stringify(input), reportSchema, 6000);
  if (!out) return null;
  const report: ReportAI = { ...out, creatoIl: new Date().toISOString(), giorni };
  const key = `analisi_ai:${tenantId}`;
  await db
    .insert(settings)
    .values({ key, value: report })
    .onConflictDoUpdate({ target: settings.key, set: { value: report } });
  return report;
}

export async function ultimoReport(tenantId: number): Promise<ReportAI | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, `analisi_ai:${tenantId}`)).limit(1);
  return (row?.value as ReportAI) ?? null;
}
