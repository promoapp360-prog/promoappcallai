import { test } from "node:test";
import assert from "node:assert/strict";
import { schedaSchema } from "../shared/schema.js";
import { parseHumanReplies } from "../server/kapso.js";

test("scheda: di base l'assistente risponde subito, attesa 3 minuti", () => {
  const s = schedaSchema.parse({});
  assert.equal(s.modalitaRisposta, "subito");
  assert.equal(s.attesaMinuti, 3);
});

test("scheda: modalità prima lo staff e limiti dell'attesa", () => {
  assert.equal(schedaSchema.parse({ modalitaRisposta: "dopo_staff", attesaMinuti: "5" }).attesaMinuti, 5);
  assert.throws(() => schedaSchema.parse({ attesaMinuti: 0 }));
  assert.throws(() => schedaSchema.parse({ attesaMinuti: 60 }));
  assert.throws(() => schedaSchema.parse({ modalitaRisposta: "mai" }));
});

test("si registrano solo i messaggi scritti dall'app, non quelli dell'assistente", () => {
  const ev = (id: string, origin: string) => ({
    message: { id, type: "text", timestamp: "1797530000", text: { body: "Arrivo" }, kapso: { direction: "outbound", origin } },
    conversation: { phone_number: "+39 333 111 2222", phone_number_id: "PN1" },
    phone_number_id: "PN1",
  });
  const r = parseHumanReplies({ data: [ev("a", "business_app"), ev("b", "cloud_api")] });
  assert.equal(r.length, 1);
  assert.equal(r[0].messageId, "a");
  assert.equal(r[0].to, "+393331112222");
  assert.equal(r[0].sentAt.getTime(), 1797530000 * 1000);
});
