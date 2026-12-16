import { useEffect, useState } from "react";
import type { Lead } from "@shared/schema";
import { api, dataOra } from "../api";

type Riga = Lead & { tenantNome: string };
const STATI = ["nuovo", "contattato", "chiuso"] as const;

export default function Contatti() {
  const [rows, setRows] = useState<Riga[] | null>(null);
  const [error, setError] = useState("");

  const load = () => api<Riga[]>("/leads").then(setRows).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const cambia = async (id: number, stato: string) => {
    await api(`/leads/${id}`, { method: "PATCH", body: { stato } });
    load();
  };

  return (
    <div className="space-y-3">
      <h2 className="font-semibold">Contatti raccolti</h2>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows?.length === 0 && <p className="text-sm text-slate-500">Nessun contatto raccolto finora.</p>}
      <ul className="space-y-2">
        {rows?.map((l) => (
          <li key={l.id} className="card space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{l.nome || "Senza nome"}{l.attivita ? ` · ${l.attivita}` : ""}</p>
              <select className="input w-auto py-1" value={l.stato} onChange={(e) => cambia(l.id, e.target.value)}>
                {STATI.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <p className="text-sm">
              <a className="text-emerald-700 underline" href={`tel:${l.telefono}`}>{l.telefono || "–"}</a>
            </p>
            {l.note && <p className="text-sm text-slate-600">{l.note}</p>}
            <p className="text-xs text-slate-400">{l.tenantNome} · {dataOra(l.createdAt)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
