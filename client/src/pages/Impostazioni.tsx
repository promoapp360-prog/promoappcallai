import { useState, type FormEvent } from "react";
import { api } from "../api";

const MIN = 5;

export default function Impostazioni({ onChanged }: { onChanged: () => void }) {
  const [attuale, setAttuale] = useState("");
  const [nuova, setNuova] = useState("");
  const [conferma, setConferma] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (nuova.length < MIN) return setMsg({ ok: false, text: `La nuova password deve avere almeno ${MIN} caratteri.` });
    if (nuova !== conferma) return setMsg({ ok: false, text: "Le due password non coincidono." });
    try {
      await api("/auth/password", { body: { attuale, nuova } });
      setMsg({ ok: true, text: "Password aggiornata." });
      setAttuale("");
      setNuova("");
      setConferma("");
      onChanged();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
  };

  return (
    <form onSubmit={submit} className="card max-w-md space-y-3">
      <h2 className="font-semibold">Cambia password</h2>
      <div>
        <label className="label">Password attuale</label>
        <input type="password" className="input" value={attuale} onChange={(e) => setAttuale(e.target.value)} />
      </div>
      <div>
        <label className="label">Nuova password (almeno {MIN} caratteri)</label>
        <input type="password" className="input" value={nuova} onChange={(e) => setNuova(e.target.value)} />
      </div>
      <div>
        <label className="label">Ripeti la nuova password</label>
        <input type="password" className="input" value={conferma} onChange={(e) => setConferma(e.target.value)} />
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
      <button className="btn">Salva</button>
    </form>
  );
}
