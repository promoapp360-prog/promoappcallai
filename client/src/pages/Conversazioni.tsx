import { useEffect, useState, type FormEvent } from "react";
import type { Contact, Message } from "@shared/schema";
import { api, dataOra } from "../api";

interface Riga {
  id: number;
  nome: string;
  waPhone: string;
  botPaused: boolean;
  ultimo: string | null;
  ultimoAt: string | null;
  finestraAperta: boolean;
}

interface Thread {
  contact: Contact & { finestraAperta: boolean };
  messages: Message[];
}

const AZIONE: Record<string, string> = {
  raccogli_contatto: "contatto raccolto",
  passa_a_persona: "passato a una persona",
  cliente_esistente: "già cliente: avvisato lo staff",
  fuori_tema: "fuori tema",
  testo_non_letto: "messaggio non testuale",
};

export function ThreadView({ contactId, onBack }: { contactId: number; onBack?: () => void }) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [testo, setTesto] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api<Thread>(`/contacts/${contactId}/messages`).then(setThread).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [contactId]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/contacts/${contactId}/reply`, { body: { testo } });
      setTesto("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleBot = async () => {
    if (!thread) return;
    await api(`/contacts/${contactId}/${thread.contact.botPaused ? "resume" : "pause"}`, { method: "POST" });
    await load();
  };

  if (!thread) return <p className="text-sm text-slate-500">{error || "Caricamento…"}</p>;
  const c = thread.contact;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {onBack && (
            <button className="mb-1 text-xs text-slate-500 hover:underline" onClick={onBack}>
              ← Tutte le conversazioni
            </button>
          )}
          <p className="font-medium">{c.nome || c.waPhone}</p>
          <p className="text-xs text-slate-500">{c.waPhone}</p>
        </div>
        <button className="btn-ghost" onClick={toggleBot}>
          {c.botPaused ? "Riattiva l'assistente" : "Metti in pausa l'assistente"}
        </button>
      </div>
      {c.botPaused && (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">L'assistente è in pausa: risponde una persona.</p>
      )}

      <div className="space-y-2">
        {thread.messages.map((m) => {
          const meta = m.meta as Record<string, unknown>;
          const azione = typeof meta.azione === "string" ? AZIONE[meta.azione] : undefined;
          return (
            <div key={m.id} className={`flex ${m.direction === "in" ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.direction === "in" ? "bg-white border border-slate-200" : "bg-emerald-50"}`}>
                <p className="whitespace-pre-wrap">{m.body}</p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {dataOra(m.createdAt)}
                  {meta.manuale ? " · inviato a mano" : ""}
                  {meta.origin === "business_app" ? " · scritto dall'app WhatsApp" : ""}
                  {azione ? ` · ${azione}` : ""}
                  {meta.send_error ? " · invio non riuscito" : ""}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {c.finestraAperta ? (
        <form onSubmit={send} className="flex gap-2">
          <textarea className="input" rows={2} placeholder="Rispondi come persona del team…" value={testo} onChange={(e) => setTesto(e.target.value)} />
          <button className="btn" disabled={busy || !testo.trim()}>Invia</button>
        </form>
      ) : (
        <p className="text-xs text-slate-500">
          Sono passate più di 24 ore dall'ultimo messaggio del cliente: WhatsApp non permette di scrivergli. Contattalo per telefono.
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

export default function Conversazioni({ tenantId }: { tenantId: number }) {
  const [rows, setRows] = useState<Riga[] | null>(null);
  const [aperta, setAperta] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Riga[]>(`/tenants/${tenantId}/conversations`).then(setRows).catch((e) => setError(e.message));
  }, [tenantId, aperta]);

  if (aperta !== null) return <ThreadView contactId={aperta} onBack={() => setAperta(null)} />;

  return (
    <div className="space-y-3">
      <h2 className="font-semibold">Conversazioni</h2>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows?.length === 0 && <p className="text-sm text-slate-500">Ancora nessuna conversazione.</p>}
      <ul className="space-y-2">
        {rows?.map((r) => (
          <li key={r.id}>
            <button className="card w-full text-left hover:border-emerald-300" onClick={() => setAperta(r.id)}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{r.nome || r.waPhone}</p>
                <span className="text-xs text-slate-400">{dataOra(r.ultimoAt)}</span>
              </div>
              <p className="truncate text-sm text-slate-600">{r.ultimo ?? "–"}</p>
              <div className="mt-1 flex gap-1">
                {r.botPaused && <span className="badge bg-amber-50 text-amber-800">risponde una persona</span>}
                {r.finestraAperta && <span className="badge bg-emerald-50 text-emerald-700">finestra 24 h aperta</span>}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
