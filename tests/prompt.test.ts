import { test } from "node:test";
import assert from "node:assert/strict";
import { schedaSchema } from "../shared/schema.js";
import { buildSystemPrompt, fallbackReply, renderScheda } from "../server/prompt.js";
import { toMessages } from "../server/brain.js";

const scheda = schedaSchema.parse({
  descrizione: "Pizzeria",
  servizi: [{ nome: "Margherita", prezzo: "7 €" }, { nome: "Calzone" }],
  regole: ["Non parlare dei concorrenti"],
});

test("i dati mancanti sono segnalati, mai inventati", () => {
  const txt = renderScheda(scheda);
  assert.match(txt, /Margherita \| prezzo: 7 €/);
  assert.match(txt, /Calzone \| prezzo: \(non indicato\)/);
  assert.match(txt, /ORARI:\n\(non indicato nella scheda\)/);
  assert.match(txt, /ALLERGENI E INGREDIENTI:\n\(non indicato nella scheda\)/);
});

test("il prompt contiene le regole fisse e quelle del titolare", () => {
  const p = buildSystemPrompt({ nomeAttivita: "Da Gino", categoria: "Ristorante", istruzioniCategoria: "Allergeni solo da scheda", scheda });
  for (const atteso of ["fuori_tema", "passa_a_persona", "raccogli_contatto", "NON puoi prenotare", "Non nominare le tecnologie", "Non parlare dei concorrenti", "Allergeni solo da scheda", "Bella domanda"]) {
    assert.ok(p.includes(atteso), `manca: ${atteso}`);
  }
});

test("il prompt è stabile (cache)", () => {
  const input = { nomeAttivita: "X", categoria: "generico", istruzioniCategoria: "", scheda };
  assert.equal(buildSystemPrompt(input), buildSystemPrompt(input));
});

test("risposta di riserva con e senza contatto", () => {
  assert.match(fallbackReply({ ...scheda, contattoUmano: "06 123456" }), /06 123456/);
  assert.doesNotMatch(fallbackReply(scheda), /urgente/);
});

test("storico: unisce i turni e parte dal cliente", () => {
  const m = toMessages([
    { role: "assistant", text: "vecchia risposta" },
    { role: "user", text: "ciao" },
    { role: "user", text: "ci sei?" },
    { role: "assistant", text: "sì" },
    { role: "user", text: "prezzi?" },
  ]);
  assert.deepEqual(m, [
    { role: "user", content: "ciao\nci sei?" },
    { role: "assistant", content: "sì" },
    { role: "user", content: "prezzi?" },
  ]);
});
