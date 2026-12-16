import { useEffect, useState, type FormEvent } from "react";
import type { CategoryTemplate, Scheda } from "@shared/schema";
import { api } from "../api";
import SchedaForm, { normalizza, schedaVuota } from "../components/SchedaForm";

interface Form {
  key: string;
  nome: string;
  istruzioni: string;
  schedaBase: Scheda;
}

export default function Categorie() {
  const [rows, setRows] = useState<CategoryTemplate[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [nuova, setNuova] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = () => api<CategoryTemplate[]>("/categories").then(setRows).catch((e) => setMsg({ ok: false, text: e.message }));
  useEffect(() => {
    load();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    try {
      await api(`/categories/${encodeURIComponent(form.key)}`, { method: "PUT", body: form });
      setMsg({ ok: true, text: "Categoria salvata." });
      setForm(null);
      load();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
  };

  if (form) {
    return (
      <form onSubmit={submit} className="space-y-4">
        <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => setForm(null)}>← Categorie</button>
        <div className="card grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Codice</label>
            <input className="input" required disabled={!nuova} value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase() })} placeholder="es. palestra" />
          </div>
          <div>
            <label className="label">Nome</label>
            <input className="input" required value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Indicazioni per l'assistente in questa categoria</label>
            <textarea className="input" rows={4} value={form.istruzioni} onChange={(e) => setForm({ ...form, istruzioni: e.target.value })} />
          </div>
        </div>
        <div className="card">
          <h3 className="mb-3 font-semibold">Scheda di partenza</h3>
          <p className="mb-3 text-xs text-slate-500">Si copia nei clienti nuovi di questa categoria.</p>
          <SchedaForm key={form.key || "nuova"} value={form.schedaBase} onChange={(s) => setForm({ ...form, schedaBase: s })} />
        </div>
        {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
        <button className="btn">Salva categoria</button>
      </form>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Modelli per categoria</h2>
        <button className="btn" onClick={() => { setNuova(true); setForm({ key: "", nome: "", istruzioni: "", schedaBase: schedaVuota() }); }}>
          Nuova categoria
        </button>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
      <ul className="space-y-2">
        {rows.map((c) => (
          <li key={c.key}>
            <button className="card w-full text-left hover:border-emerald-300" onClick={() => { setNuova(false); setForm({ key: c.key, nome: c.nome, istruzioni: c.istruzioni, schedaBase: normalizza(c.schedaBase) }); }}>
              <p className="font-medium">{c.nome}</p>
              <p className="line-clamp-2 text-xs text-slate-500">{c.istruzioni || "Nessuna indicazione specifica"}</p>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
