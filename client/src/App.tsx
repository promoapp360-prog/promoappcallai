import { useEffect, useState } from "react";
import { Link, Route, Switch, useLocation, Redirect } from "wouter";
import { api } from "./api";
import Login from "./pages/Login";
import Clienti from "./pages/Clienti";
import SchedaCliente from "./pages/SchedaCliente";
import Conversazioni from "./pages/Conversazioni";
import Contatti from "./pages/Contatti";
import Passaggi from "./pages/Passaggi";
import Categorie from "./pages/Categorie";
import Impostazioni from "./pages/Impostazioni";
import Imparare from "./pages/Imparare";
import Analisi from "./pages/Analisi";

interface Me {
  admin: boolean;
  passwordIniziale?: boolean;
}

const NAV = [
  ["/admin", "Clienti"],
  ["/admin/passaggi", "Da gestire"],
  ["/admin/imparare", "Da imparare"],
  ["/admin/analisi", "Analisi"],
  ["/admin/contatti", "Contatti"],
  ["/admin/categorie", "Categorie"],
  ["/admin/impostazioni", "Impostazioni"],
] as const;

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [location] = useLocation();

  const refresh = () => api<Me>("/auth/me").then(setMe).catch(() => setMe({ admin: false }));
  useEffect(() => {
    refresh();
  }, []);

  if (!me) return <p className="p-6 text-sm text-slate-500">Caricamento…</p>;
  if (!me.admin) return <Login onLogin={refresh} />;

  const logout = async () => {
    await api("/auth/logout", { method: "POST" });
    refresh();
  };

  return (
    <div className="mx-auto min-h-screen max-w-5xl pb-16">
      <header className="print:hidden sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="flex items-center justify-between px-4 py-3">
          <span className="font-semibold text-emerald-800">PromoApp AI Call</span>
          <button className="text-sm text-slate-500 hover:text-slate-800" onClick={logout}>
            Esci
          </button>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 text-sm">
          {NAV.map(([href, label]) => {
            const active = href === "/admin" ? location === "/admin" || location.startsWith("/admin/clienti") : location.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 ${active ? "bg-emerald-50 font-medium text-emerald-800" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      </header>

      {me.passwordIniziale && (
        <div className="print:hidden mx-4 mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Stai usando la password iniziale. <Link href="/admin/impostazioni" className="underline">Cambiala ora</Link>.
        </div>
      )}

      <main className="p-4">
        <Switch>
          <Route path="/admin" component={Clienti} />
          <Route path="/admin/clienti/nuovo">{() => <SchedaCliente id={null} />}</Route>
          <Route path="/admin/clienti/:id">{(p) => <SchedaCliente id={Number(p.id)} />}</Route>
          <Route path="/admin/clienti/:id/conversazioni">{(p) => <Conversazioni tenantId={Number(p.id)} />}</Route>
          <Route path="/admin/passaggi" component={Passaggi} />
          <Route path="/admin/imparare" component={Imparare} />
          <Route path="/admin/analisi" component={Analisi} />
          <Route path="/admin/contatti" component={Contatti} />
          <Route path="/admin/categorie" component={Categorie} />
          <Route path="/admin/impostazioni">{() => <Impostazioni onChanged={refresh} />}</Route>
          <Route>
            <Redirect to="/admin" />
          </Route>
        </Switch>
      </main>
    </div>
  );
}
