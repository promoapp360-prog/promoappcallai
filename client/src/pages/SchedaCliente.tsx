import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import type { CategoryTemplate, Scheda, Tenant } from "@shared/schema";
import { api } from "../api";
import SchedaForm, { normalizza, schedaVuota } from "../components/SchedaForm";

interface Form {
  nome: string;
  slug: string;
  categoria: string;
  attivo: boolean;
  kapsoPhoneNumberId: string;
  notifyEmail: string;
  kapsoWebhookSecret: string; // vuoto = non cambiare
  scheda: Scheda;
}

type TenantPubblico = Omit<Tenant, "kapsoWebhookSecret"> & { haSecretWebhook: boolean };

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export default function SchedaCliente({ id }: { id: number | null }) {
  const [, navigate] = useLocation();
  const [categorie, setCategorie] = useState<CategoryTemplate[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [haSecret, setHaSecret] = useState(false);

  useEffect(() => {
    api<CategoryTemplate[]>("/categories").then(setCategorie).catch(() => undefined);
    if (id === null) {
      setForm({ nome: "", slug: "", categoria: "generico", attivo: true, kapsoPhoneNumberId: "", notifyEmail: "", kapsoWebhookSecret: "", scheda: schedaVuota() });
    } else {
      api<TenantPubblico>(`/tenants/${id}`)
        .then((t) => {
          setHaSecret(t.haSecretWebhook);
          setForm({
            nome: t.nome,
            slug: t.slug,
            categoria: t.categoria,
            attivo: t.attivo,
            kapsoPhoneNumberId: t.kapsoPhoneNumberId ?? "",
            notifyEmail: t.notifyEmail,
            kapsoWebhookSecret: "",
            scheda: normalizza(t.scheda),
          });
        })
        .catch((e) => setMsg({ ok: false, text: e.message }));
    }
  }, [id]);

  if (!form) return <p className="text-sm text-slate-500">{msg?.text ?? "Caricamento…"}</p>;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });

  // Per un cliente nuovo, scegliere la categoria precompila la scheda con il modello.
  const sceltaCategoria = (key: string) => {
    const tpl = categorie.find((c) => c.key === key);
    if (id === null && tpl) setForm({ ...form, categoria: key, scheda: normalizza(tpl.schedaBase) });
    else set("categoria", key);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const body = { ...form, slug: form.slug || slugify(form.nome) };
      if (id === null) {
        const t = await api<TenantPubblico>("/tenants", { body });
        navigate(`/admin/clienti/${t.id}`);
      } else {
        const t = await api<TenantPubblico>(`/tenants/${id}`, { method: "PUT", body });
        setHaSecret(t.haSecretWebhook);
        setForm({ ...form, kapsoWebhookSecret: "" });
      }
      setMsg({ ok: true, text: "Scheda salvata." });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{id === null ? "Nuovo cliente" : form.nome}</h2>
        {id !== null && <Link href={`/admin/clienti/${id}/conversazioni`} className="btn-ghost">Conversazioni</Link>}
      </div>

      <div className="card grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Nome attività</label>
          <input className="input" required value={form.nome} onChange={(e) => set("nome", e.target.value)} />
        </div>
        <div>
          <label className="label">Codice (slug)</label>
          <input className="input" placeholder={slugify(form.nome)} value={form.slug} onChange={(e) => set("slug", e.target.value)} />
        </div>
        <div>
          <label className="label">Categoria</label>
          <select className="input" value={form.categoria} onChange={(e) => sceltaCategoria(e.target.value)}>
            {categorie.map((c) => (
              <option key={c.key} value={c.key}>{c.nome}</option>
            ))}
            {!categorie.some((c) => c.key === form.categoria) && <option value={form.categoria}>{form.categoria}</option>}
          </select>
        </div>
        <div>
          <label className="label">ID numero WhatsApp (phone_number_id)</label>
          <input className="input" value={form.kapsoPhoneNumberId} onChange={(e) => set("kapsoPhoneNumberId", e.target.value)} />
        </div>
        <div>
          <label className="label">Secret del webhook Kapso</label>
          <input
            className="input"
            type="password"
            autoComplete="off"
            placeholder={haSecret ? "Impostato. Lascia vuoto per non cambiarlo" : "Incolla qui il secret (··· → Copy secret)"}
            value={form.kapsoWebhookSecret}
            onChange={(e) => set("kapsoWebhookSecret", e.target.value)}
          />
          <p className="mt-1 text-xs text-slate-500">{haSecret ? "✓ Secret salvato" : "Nessun secret salvato per questo numero"}</p>
        </div>
        <div>
          <label className="label">Email per gli avvisi al titolare</label>
          <input className="input" type="email" value={form.notifyEmail} onChange={(e) => set("notifyEmail", e.target.value)} />
        </div>
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" checked={form.attivo} onChange={(e) => set("attivo", e.target.checked)} />
          Assistente attivo
        </label>
      </div>

      <div className="card">
        <h3 className="mb-3 font-semibold">Scheda dell'attività</h3>
        <SchedaForm key={id ?? `nuovo-${form.categoria}`} value={form.scheda} onChange={(s) => set("scheda", s)} />
      </div>

      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
      <div className="sticky bottom-0 bg-slate-50 py-3">
        <button className="btn" disabled={busy}>Salva scheda</button>
      </div>
    </form>
  );
}
