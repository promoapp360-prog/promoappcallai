import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { Tenant } from "@shared/schema";
import { api } from "../api";

interface Summary {
  leadNuovi: number;
  passaggiAperti: number;
  clienti: number;
}

export default function Clienti() {
  const [rows, setRows] = useState<Tenant[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Tenant[]>("/tenants").then(setRows).catch((e) => setError(e.message));
    api<Summary>("/summary").then(setSummary).catch(() => undefined);
  }, []);

  return (
    <div className="space-y-4">
      {summary && (
        <div className="grid grid-cols-2 gap-3">
          <Link href="/admin/passaggi" className="card block">
            <p className="text-2xl font-semibold text-amber-700">{summary.passaggiAperti}</p>
            <p className="text-xs text-slate-500">conversazioni da gestire</p>
          </Link>
          <Link href="/admin/contatti" className="card block">
            <p className="text-2xl font-semibold text-emerald-700">{summary.leadNuovi}</p>
            <p className="text-xs text-slate-500">nuovi contatti</p>
          </Link>
        </div>
      )}
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Clienti</h2>
        <Link href="/admin/clienti/nuovo" className="btn">Nuovo cliente</Link>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows?.length === 0 && <p className="text-sm text-slate-500">Nessun cliente. Esegui il seed o creane uno.</p>}
      <ul className="space-y-2">
        {rows?.map((t) => (
          <li key={t.id} className="card flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium">
                {t.nome}{" "}
                <span className={`badge ${t.attivo ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  {t.attivo ? "attivo" : "spento"}
                </span>
              </p>
              <p className="text-xs text-slate-500">
                {t.categoria} · {t.kapsoPhoneNumberId ? `numero ${t.kapsoPhoneNumberId}` : "numero WhatsApp non collegato"}
              </p>
            </div>
            <div className="flex gap-2">
              <Link href={`/admin/clienti/${t.id}/conversazioni`} className="btn-ghost">Conversazioni</Link>
              <Link href={`/admin/clienti/${t.id}`} className="btn-ghost">Scheda</Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
