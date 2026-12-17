import { useEffect, useState } from "react";
import type { Proposta } from "@shared/schema";
import { api, dataOra } from "../api";

type Riga = Proposta & { tenantNome: string };
type Stato = "proposta" | "approvata" | "scartata";

function Scheda({ p, onDone }: { p: Riga; onDone: () => void }) {
  const [domanda, setDomanda] = useState(p.domanda);
  const [risposta, setRisposta] = useState(p.risposta);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const azione = async (tipo: "approva" | "scarta") => {
    setBusy(true);
    setError("");
    try {
      await api(`/proposte/${p.id}/${tipo}`, { method: "POST", body: tipo === "approva" ? { domanda, risposta } : {} });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <li className="card space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
        <span>{p.tenantNome}</span>
        <span>{dataOra(p.createdAt)}</span>
      </div>
      {p.esempio && (
        <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
          Il cliente aveva scritto: «{p.esempio}»
        </p>
      )}
      {p.nota && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Da verificare: {p.nota}</p>}
      {p.stato === "proposta" ? (
        <>
          <div>
            <label className="label">Domanda</label>
            <input className="input" value={domanda} onChange={(e) => setDomanda(e.target.value)} />
          </div>
          <div>
            <label className="label">Risposta che darà l'assistente</label>
            <textarea className="input min-h-24" value={risposta} onChange={(e) => setRisposta(e.target.value)} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button className="btn" disabled={busy} onClick={() => azione("approva")}>
              Approva
            </button>
            <button className="btn-ghost" disabled={busy} onClick={() => azione("scarta")}>
              Scarta
            </button>
          </div>
        </>
      ) : (
        <div className="text-sm">
          <p className="font-medium">{p.domanda}</p>
          <p className="text-slate-600">{p.risposta}</p>
        </div>
      )}
    </li>
  );
}

export default function Imparare() {
  const [stato, setStato] = useState<Stato>("proposta");
  const [rows, setRows] = useState<Riga[] | null>(null);
  const [giro, setGiro] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Riga[]>(`/proposte?stato=${stato}`).then(setRows).catch((e) => setError(e.message));
  }, [stato, giro]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Risposte da imparare</h2>
        <select className="input w-auto py-1" value={stato} onChange={(e) => setStato(e.target.value as Stato)}>
          <option value="proposta">Da approvare</option>
          <option value="approvata">Approvate</option>
          <option value="scartata">Scartate</option>
        </select>
      </div>
      <p className="text-xs text-slate-500">
        Quando l'assistente passa una domanda a voi e rispondete, il sistema propone qui una domanda frequente nuova.
        Se la approvi entra nella scheda e da quel momento l'assistente risponde da solo. Niente entra senza la tua approvazione.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows?.length === 0 && <p className="text-sm text-slate-500">Nessuna proposta.</p>}
      <ul className="space-y-3">
        {rows?.map((p) => (
          <Scheda key={p.id} p={p} onDone={() => setGiro((g) => g + 1)} />
        ))}
      </ul>
    </div>
  );
}
