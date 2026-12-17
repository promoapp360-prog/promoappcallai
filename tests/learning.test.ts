import { test } from "node:test";
import assert from "node:assert/strict";
import { ruolo } from "../server/learning.js";
import { costoStimato } from "../server/analytics.js";

test("riconosce chi ha scritto: cliente, staff (app o pannello), assistente", () => {
  assert.equal(ruolo({ direction: "in", meta: {} }), "CLIENTE");
  assert.equal(ruolo({ direction: "out", meta: { origin: "business_app" } }), "STAFF");
  assert.equal(ruolo({ direction: "out", meta: { manuale: true } }), "STAFF");
  assert.equal(ruolo({ direction: "out", meta: { azione: "rispondi" } }), "ASSISTENTE");
});

test("stima dei costi per modello", () => {
  assert.equal(costoStimato("claude-opus-5-5", 1_000_000, 0, 0), 4);
  assert.equal(costoStimato("claude-opus-5-5", 0, 1_000_000, 0), 20);
  assert.equal(costoStimato("claude-haiku-5-5", 1_000_000, 1_000_000, 0), 0.6);
  assert.equal(costoStimato("sconosciuto", 1_000_000, 0, 0), 4); // prudente: prezzo più alto
});
