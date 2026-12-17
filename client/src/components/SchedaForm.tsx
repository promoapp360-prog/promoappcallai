import { useState } from "react";
import type { Scheda } from "@shared/schema";

export const schedaVuota = (): Scheda => ({
  descrizione: "",
  servizi: [],
  orari: "",
  indirizzo: "",
  tono: "cordiale, diretto, dai del tu solo se il cliente lo fa per primo",
  faq: [],
  regole: [],
  contattoUmano: "",
  allergeni: "",
  firma: "PromoApp",
  modalitaRisposta: "subito",
  attesaSecondi: 10,
});

export function normalizza(s: Partial<Scheda> | null | undefined): Scheda {
  return { ...schedaVuota(), ...(s ?? {}) };
}

function Area({ label, hint, value, onChange, rows = 3 }: { label: string; hint?: string; value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <div>
      <label className="label">{label}</label>
      <textarea className="input" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export default function SchedaForm({ value, onChange }: { value: Scheda; onChange: (s: Scheda) => void }) {
  const set = <K extends keyof Scheda>(k: K, v: Scheda[K]) => onChange({ ...value, [k]: v });
  // Testo libero per le regole: si divide in righe solo nel dato salvato, così si può andare a capo.
  const [regoleText, setRegoleText] = useState(value.regole.join("\n"));

  return (
    <div className="space-y-4">
      <Area label="Descrizione dell'attività" rows={4} value={value.descrizione} onChange={(v) => set("descrizione", v)} />

      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="label mb-0">Servizi e prezzi</span>
          <button type="button" className="btn-ghost py-1 text-xs" onClick={() => set("servizi", [...value.servizi, { nome: "", prezzo: "", durata: "", note: "" }])}>
            + Servizio
          </button>
        </div>
        <p className="mb-2 text-xs text-slate-500">L'assistente cita solo i prezzi scritti qui. Se il prezzo è vuoto, passa a una persona.</p>
        <div className="space-y-2">
          {value.servizi.map((s, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[2fr_1fr_1fr_2fr_auto]">
              {(["nome", "prezzo", "durata", "note"] as const).map((k) => (
                <input
                  key={k}
                  className="input"
                  placeholder={k}
                  value={s[k]}
                  onChange={(e) => set("servizi", value.servizi.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))}
                />
              ))}
              <button type="button" className="btn-ghost text-red-600" onClick={() => set("servizi", value.servizi.filter((_, j) => j !== i))}>
                Togli
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Area label="Orari" value={value.orari} onChange={(v) => set("orari", v)} hint="Es. lun-ven 9-19, sab 9-13, domenica chiuso" />
        <Area label="Indirizzo" value={value.indirizzo} onChange={(v) => set("indirizzo", v)} />
      </div>

      <Area label="Tono di voce" rows={2} value={value.tono} onChange={(v) => set("tono", v)} />

      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="label mb-0">Domande frequenti</span>
          <button type="button" className="btn-ghost py-1 text-xs" onClick={() => set("faq", [...value.faq, { domanda: "", risposta: "" }])}>
            + Domanda
          </button>
        </div>
        <div className="space-y-2">
          {value.faq.map((f, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-2">
              <input className="input" placeholder="Domanda" value={f.domanda} onChange={(e) => set("faq", value.faq.map((x, j) => (j === i ? { ...x, domanda: e.target.value } : x)))} />
              <textarea className="input" rows={2} placeholder="Risposta" value={f.risposta} onChange={(e) => set("faq", value.faq.map((x, j) => (j === i ? { ...x, risposta: e.target.value } : x)))} />
              <button type="button" className="text-xs text-red-600" onClick={() => set("faq", value.faq.filter((_, j) => j !== i))}>
                Togli domanda
              </button>
            </div>
          ))}
        </div>
      </div>

      <Area
        label="Regole (una per riga)"
        rows={4}
        value={regoleText}
        onChange={(v) => {
          setRegoleText(v);
          set("regole", v.split("\n").map((r) => r.trim()).filter(Boolean));
        }}
        hint='Es. "Non rispondere a domande sui prezzi dei colori", "Non parlare dei concorrenti"'
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Area label="Allergeni e ingredienti (ristoranti)" value={value.allergeni} onChange={(v) => set("allergeni", v)} hint="Solo informazioni verificate dal titolare." />
        <Area label="Contatto di una persona" value={value.contattoUmano} onChange={(v) => set("contattoUmano", v)} hint="Mostrato al cliente quando l'assistente passa la conversazione." />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Quando risponde l'assistente</label>
          <select
            className="input"
            value={value.modalitaRisposta}
            onChange={(e) => set("modalitaRisposta", e.target.value as Scheda["modalitaRisposta"])}
          >
            <option value="subito">Subito (numero usato solo dall'assistente)</option>
            <option value="dopo_staff">Prima lo staff, poi l'assistente</option>
          </select>
          <p className="mt-1 text-xs text-slate-500">
            "Prima lo staff": per i numeri che lo staff usa anche dall'app WhatsApp Business. L'assistente risponde dopo
            pochi secondi, ma non interviene nelle chat in cui lo staff ha scritto negli ultimi 30 minuti.
          </p>
        </div>
        {value.modalitaRisposta === "dopo_staff" && (
          <div>
            <label className="label">Secondi di attesa</label>
            <input
              className="input"
              type="number"
              min={0}
              max={600}
              value={value.attesaSecondi}
              onChange={(e) => set("attesaSecondi", Math.min(600, Math.max(0, Math.round(Number(e.target.value) || 0))))}
            />
          </div>
        )}
      </div>

      <div className="max-w-xs">
        <label className="label">Firma del primo messaggio</label>
        <input className="input" value={value.firma} onChange={(e) => set("firma", e.target.value)} />
      </div>
    </div>
  );
}
