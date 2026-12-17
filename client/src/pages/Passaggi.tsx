import { useEffect, useState } from "react";
import type { Handoff } from "@shared/schema";
import { api, dataOra } from "../api";
import { ThreadView } from "./Conversazioni";

type Riga = Handoff & { tenantNome: string; contactNome: string; waPhone: string; finestraAperta: boolean };

export default function Passaggi() {
  const [stato, setStato] = useState<"aperto" | "chiuso">("aperto");
  const [rows, setRows] = useState<Riga[] | null>(null);
  const [aperta, setAperta] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Riga[]>(`/handoffs?stato=${stato}`).then(setRows).catch((e) => setError(e.message));
  }, [stato, aperta]);

  if (aperta !== null) return <ThreadView contactId={aperta} onBack={() => setAperta(null)} />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Conversazioni passate a una persona</h2>
        <select className="input w-auto py-1" value={stato} onChange={(e) => setStato(e.target.value as "aperto" | "chiuso")}>
          <option value="aperto">Da gestire</option>
          <option value="chiuso">Gestite</option>
        </select>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows?.length === 0 && <p className="text-sm text-slate-500">Niente da gestire.</p>}
      <ul className="space-y-2">
        {rows?.map((h) => (
          <li key={h.id}>
            <button className="card w-full text-left hover:border-emerald-300" onClick={() => setAperta(h.contactId)}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{h.contactNome || h.waPhone}</p>
                <span className="text-xs text-slate-400">{dataOra(h.createdAt)}</span>
              </div>
              <p className="text-sm text-slate-600">{h.motivo}</p>
              <p className="mt-1 text-xs text-slate-400">
                {h.tenantNome} · {h.finestraAperta ? "puoi rispondere su WhatsApp" : "finestra 24 h chiusa: chiama il cliente"}
              </p>
            </button>
          </li>
        ))}
      </ul>
      {stato === "aperto" && (
        <p className="text-xs text-slate-500">Si chiudono da soli quando rispondete al cliente (dall'app WhatsApp o dal pannello).</p>
      )}
    </div>
  );
}
