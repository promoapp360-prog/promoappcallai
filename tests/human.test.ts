import { test } from "node:test";
import assert from "node:assert/strict";
import { isHumanActive } from "../server/human.js";
import { parseHumanReplies, parseInbound } from "../server/kapso.js";

const ora = new Date("2026-12-17T18:00:00Z");
const fa = (minuti: number) => new Date(ora.getTime() - minuti * 60_000);
const pauseMs = 12 * 3_600_000;

test("una persona ha scritto dall'app di recente: l'assistente tace", () => {
  assert.equal(isHumanActive({ now: ora, pauseMs, lastHumanAt: fa(30), kapsoLastOutboundAt: null, lastBotOutAt: null }), true);
});

test("la pausa scade dopo le ore indicate", () => {
  assert.equal(isHumanActive({ now: ora, pauseMs, lastHumanAt: fa(13 * 60), kapsoLastOutboundAt: null, lastBotOutAt: null }), false);
});

test("Kapso segnala un'uscita recente che non è dell'assistente: tace", () => {
  assert.equal(isHumanActive({ now: ora, pauseMs, lastHumanAt: null, kapsoLastOutboundAt: fa(10), lastBotOutAt: fa(120) }), true);
  assert.equal(isHumanActive({ now: ora, pauseMs, lastHumanAt: null, kapsoLastOutboundAt: fa(10), lastBotOutAt: null }), true);
});

test("l'ultima uscita è la risposta dell'assistente: risponde", () => {
  assert.equal(isHumanActive({ now: ora, pauseMs, lastHumanAt: null, kapsoLastOutboundAt: fa(10), lastBotOutAt: fa(10.5) }), false);
  assert.equal(isHumanActive({ now: ora, pauseMs, lastHumanAt: null, kapsoLastOutboundAt: null, lastBotOutAt: null }), false);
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

test("il messaggio in arrivo porta l'ultima uscita vista da Kapso", () => {
  const [m] = parseInbound({
    message: { id: "x", type: "text", text: { body: "ciao" }, kapso: { direction: "inbound" } },
    conversation: { phone_number: "393331112222", kapso: { last_outbound_at: "2026-12-17T17:25:01.000000Z" } },
    phone_number_id: "PN1",
  });
  assert.equal(m.lastOutboundAt?.toISOString(), "2026-12-17T17:25:01.000Z");
});
