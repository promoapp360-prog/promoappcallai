import { useEffect, useState } from "react";
import type { Tenant } from "@shared/schema";
import { api, dataOra } from "../api";

interface Stats {
  giorni: number;
  dal: string;
  messaggiRicevuti: number;
  conversazioni: number;
  nuoviClienti: number;
  risposteAssistente: number;
  risposteStaff: number;
  risolteDaSola: number | null;
  tempoRispostaSecondi: { mediana: number | null; p90: number | null };
  azioni: Record<string, number>;
  contattiRaccolti: { n: number; nuovi: number; contattati: number; chiusi: number };
  passaggi: { n: number; contatti: number; aperti: number; motivi: { motivo: string; data: string }[] };
  errori: { invio: number; ai: number };
  perOra: number[];
  perGiorno: { giorno: string; ricevuti: number; assistente: number }[];
  costi: { aiDollari: number; perRisposta: number };
  proposte: { attesa: number; approvate: number };
}
interface Report {
  sintesi: string;
  commerciale: string[];
  costi: string[];
  problemi: string[];
  previsioni: string[];
  azioni: string[];
  messaggioPerIlCliente: string;
  creatoIl: string;
  giorni: number;
}

const euro = (v: number) => v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const secondi = (v: number | null) => (v === null ? "–" : v < 60 ? `${Math.round(v)} s` : `${Math.round(v / 60)} min`);

function Numero({ valore, etichetta, tono = "text-slate-900" }: { valore: string | number; etichetta: string; tono?: string }) {
  return (
    <div className="card">
      <p className={`text-2xl font-semibold ${tono}`}>{valore}</p>
      <p className="text-xs text-slate-500">{etichetta}</p>
    </div>
  );
}

function Barre({ valori, etichette }: { valori: number[]; etichette: string[] }) {
  const max = Math.max(1, ...valori);
  return (
    <div className="flex h-28 items-end gap-0.5">
      {valori.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col items-center justify-end" title={`${etichette[i]}: ${v}`}>
          <div className="w-full rounded-t bg-emerald-600/80" style={{ height: `${(v / max) * 100}%`, minHeight: v ? 2 : 0 }} />
          <span className="mt-1 text-[9px] text-slate-400">{etichette[i]}</span>
        </div>
      ))}
    </div>
  );
}

function Elenco({ titolo, voci }: { titolo: string; voci: string[] }) {
  if (!voci.length) return null;
  return (
    <div>
      <p className="text-sm font-medium">{titolo}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
        {voci.map((v, i) => (
          <li key={i}>{v}</li>
        ))}
      </ul>
    </div>
  );
}

export default function Analisi() {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tid, setTid] = useState<number | null>(null);
  const [giorni, setGiorni] = useState(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Tenant[]>("/tenants")
      .then((t) => {
        setTenants(t);
        if (t.length) setTid(t[0].id);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!tid) return;
    setStats(null);
    api<{ stats: Stats; report: Report | null }>(`/tenants/${tid}/analisi?giorni=${giorni}`)
      .then((r) => {
        setStats(r.stats);
        setReport(r.report);
      })
      .catch((e) => setError(e.message));
  }, [tid, giorni]);

  const analizza = async () => {
    if (!tid) return;
    setBusy(true);
    setError("");
    try {
      setReport(await api<Report>(`/tenants/${tid}/analisi/ai`, { method: "POST", body: { giorni } }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tenant = tenants.find((t) => t.id === tid);
  const s = stats;
  const conversazioniCosto = s && s.conversazioni ? s.costi.aiDollari / s.conversazioni : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <select className="input w-auto py-1" value={tid ?? ""} onChange={(e) => setTid(Number(e.target.value))}>
          {tenants.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </select>
        <select className="input w-auto py-1" value={giorni} onChange={(e) => setGiorni(Number(e.target.value))}>
          <option value={7}>Ultimi 7 giorni</option>
          <option value={30}>Ultimi 30 giorni</option>
          <option value={90}>Ultimi 90 giorni</option>
        </select>
        <button className="btn-ghost ml-auto" onClick={() => window.print()} disabled={!s}>
          Stampa / PDF per il cliente
        </button>
      </div>

      <div>
        <h2 className="text-lg font-semibold">Rapporto assistente WhatsApp – {tenant?.nome ?? ""}</h2>
        {s && (
          <p className="text-xs text-slate-500">
            Dal {dataOra(s.dal).slice(0, 10)} a oggi · ultimi {s.giorni} giorni
          </p>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!s && !error && <p className="text-sm text-slate-500">Caricamento…</p>}

      {s && (
        <>
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-600">Attività</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Numero valore={s.messaggiRicevuti} etichetta="messaggi ricevuti" />
              <Numero valore={s.conversazioni} etichetta="clienti che hanno scritto" />
              <Numero valore={s.risposteAssistente} etichetta="risposte dell'assistente" tono="text-emerald-700" />
              <Numero valore={secondi(s.tempoRispostaSecondi.mediana)} etichetta="tempo tipico di risposta" tono="text-emerald-700" />
            </div>
            <div className="card">
              <p className="mb-2 text-xs text-slate-500">Messaggi ricevuti per ora del giorno</p>
              <Barre valori={s.perOra} etichette={s.perOra.map((_, h) => String(h))} />
              {(() => {
                const fuori = s.perOra.filter((_, h) => h < 9 || h >= 19).reduce((a, b) => a + b, 0);
                return s.messaggiRicevuti ? (
                  <p className="mt-2 text-xs text-slate-600">
                    {Math.round((fuori / s.messaggiRicevuti) * 100)}% dei messaggi è arrivato prima delle 9 o dopo le 19: l'assistente ha
                    risposto anche lì.
                  </p>
                ) : null;
              })()}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-600">Commerciale</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Numero valore={s.contattiRaccolti.n} etichetta="contatti raccolti" tono="text-emerald-700" />
              <Numero valore={s.nuoviClienti} etichetta="nuovi numeri che hanno scritto" />
              <Numero
                valore={s.risolteDaSola === null ? "–" : `${s.risolteDaSola}%`}
                etichetta="conversazioni gestite senza una persona"
                tono="text-emerald-700"
              />
              <Numero valore={s.passaggi.n} etichetta="domande passate allo staff" tono="text-amber-700" />
            </div>
            {s.contattiRaccolti.n > 0 && (
              <p className="text-xs text-slate-600">
                Contatti: {s.contattiRaccolti.nuovi} da richiamare · {s.contattiRaccolti.contattati} richiamati · {s.contattiRaccolti.chiusi} chiusi
              </p>
            )}
          </section>

          <section className="space-y-2 print:hidden">
            <h3 className="text-sm font-semibold text-slate-600">Costi (stima, solo per noi: non compare nella stampa)</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Numero valore={`$ ${euro(s.costi.aiDollari)}`} etichetta="intelligenza artificiale nel periodo" />
              <Numero valore={`$ ${euro(conversazioniCosto)}`} etichetta="per cliente che ha scritto" />
              <Numero valore="0,00 €" etichetta="messaggi WhatsApp (risposte entro 24 ore)" />
            </div>
            <p className="text-xs text-slate-500">
              Stima calcolata dalle risposte registrate. Server e piano WhatsApp hanno un costo fisso a parte.
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-600">Qualità ed errori</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Numero valore={s.errori.invio} etichetta="messaggi non consegnati" tono={s.errori.invio ? "text-red-600" : "text-slate-900"} />
              <Numero valore={s.errori.ai} etichetta="risposte non riuscite" tono={s.errori.ai ? "text-red-600" : "text-slate-900"} />
              <Numero valore={s.azioni.fuori_tema ?? 0} etichetta="domande fuori tema respinte" />
              <Numero valore={s.proposte.attesa} etichetta="risposte nuove da approvare" tono="text-amber-700" />
            </div>
            {s.passaggi.motivi.length > 0 && (
              <div className="card">
                <p className="mb-1 text-xs text-slate-500">Perché l'assistente ha passato la domanda allo staff</p>
                <ul className="space-y-1 text-sm">
                  {s.passaggi.motivi.map((m, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span>{m.motivo}</span>
                      <span className="shrink-0 text-xs text-slate-400">{m.data}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="card space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Analisi e previsioni</h3>
              <button className="btn print:hidden" onClick={analizza} disabled={busy}>
                {busy ? "Analizzo…" : report ? "Aggiorna analisi" : "Analizza"}
              </button>
            </div>
            {!report && <p className="text-sm text-slate-500">Premi "Analizza": legge i dati del periodo e scrive cosa va bene, cosa non va e cosa fare.</p>}
            {report && (
              <>
                <p className="text-xs text-slate-400">
                  Analisi del {dataOra(report.creatoIl)} sugli ultimi {report.giorni} giorni
                </p>
                <p className="text-sm">{report.sintesi}</p>
                <Elenco titolo="Commerciale" voci={report.commerciale} />
                <Elenco titolo="Costi" voci={report.costi} />
                <Elenco titolo="Problemi" voci={report.problemi} />
                <Elenco titolo="Cosa può succedere" voci={report.previsioni} />
                <Elenco titolo="Cosa fare" voci={report.azioni} />
                <div className="rounded-lg bg-emerald-50 p-3">
                  <p className="text-xs font-medium text-emerald-800">Messaggio per il cliente</p>
                  <p className="text-sm text-emerald-950">{report.messaggioPerIlCliente}</p>
                </div>
              </>
            )}
          </section>
          <p className="hidden text-center text-xs text-slate-400 print:block">Rapporto preparato da PromoApp</p>
        </>
      )}
    </div>
  );
}
