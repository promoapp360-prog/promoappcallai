// Dati iniziali, da eseguire una volta (npm run seed). Idempotente: non sovrascrive nulla di esistente.
// Crea i modelli di categoria e la scheda di PromoApp (da completare dal pannello). Nessun dato demo.
import { db, pool } from "../server/db.js";
import { categoryTemplates, schedaSchema, tenants } from "../shared/schema.js";

const base = (over: Partial<Record<string, unknown>> = {}) => schedaSchema.parse(over);

const categorie = [
  {
    key: "salone",
    nome: "Salone (parrucchiere, barbiere, centro estetico)",
    istruzioni:
      "I clienti chiedono soprattutto prezzi dei trattamenti, durata, orari e disponibilità. Non confermare appuntamenti: raccogli nome e telefono per farli richiamare. Non dare consigli medici o dermatologici.",
    schedaBase: base({ tono: "cordiale e accogliente, frasi brevi" }),
  },
  {
    key: "ristorante",
    nome: "Ristorante, pizzeria, bar",
    istruzioni:
      "Allergeni e ingredienti: rispondi solo con quanto scritto nella scheda; se manca, passa a una persona e invita a segnalare l'allergia al personale. Non confermare tavoli: raccogli nome, telefono, giorno, ora e numero di persone.",
    schedaBase: base({ tono: "caloroso e informale" }),
  },
  {
    key: "negozio",
    nome: "Negozio",
    istruzioni:
      "Non garantire disponibilità di prodotti o taglie se non è scritta nella scheda: proponi di far verificare a una persona. Non promettere sconti.",
    schedaBase: base({ tono: "cordiale e pratico" }),
  },
  {
    key: "studio",
    nome: "Studio professionale (medico, legale, tecnico)",
    istruzioni:
      "Non dare mai pareri professionali (medici, legali, fiscali): passa a una persona. Rispondi solo su servizi, orari, sede e modalità di contatto.",
    schedaBase: base({ tono: "professionale e chiaro, dai del lei" }),
  },
  {
    key: "generico",
    nome: "Attività generica",
    istruzioni: "",
    schedaBase: base(),
  },
];

async function main() {
  for (const c of categorie) {
    await db.insert(categoryTemplates).values(c).onConflictDoNothing({ target: categoryTemplates.key });
  }

  // Cliente della fase 1. Il numero WhatsApp e i contenuti si completano dal pannello.
  await db
    .insert(tenants)
    .values({
      slug: "promoapp",
      nome: "PromoApp",
      categoria: "generico",
      attivo: true,
      scheda: base({
        descrizione:
          "PromoApp realizza per piccole attività italiane un assistente virtuale su WhatsApp che risponde ai clienti a qualsiasi ora: informazioni su servizi, prezzi e orari, raccolta delle richieste di contatto e passaggio a una persona quando serve. Si adatta a saloni, ristoranti, negozi, studi e altre attività.",
        regole: [
          "Per prezzi e preventivi di PromoApp usa solo i dati dei servizi; se mancano, proponi di essere ricontattati.",
          "A chi è interessato proponi una demo e raccogli nome, attività e telefono.",
        ],
        firma: "PromoApp",
      }),
    })
    .onConflictDoNothing({ target: tenants.slug });

  console.log("Dati iniziali pronti.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
