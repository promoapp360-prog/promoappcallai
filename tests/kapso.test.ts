import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { parseInbound, verifySignature } from "../server/kapso.js";

const secret = "segreto-di-prova";
const sign = (raw: Buffer) => crypto.createHmac("sha256", secret).update(raw).digest("hex");

const evento = (id: string, text: string, direction = "inbound") => ({
  message: { id, type: "text", text: { body: text }, kapso: { direction, content: text } },
  conversation: { phone_number: "+39 333 111 2222", phone_number_id: "PN1", kapso: { contact_name: "Anna" } },
  phone_number_id: "PN1",
});

test("firma valida accettata", () => {
  const raw = Buffer.from(JSON.stringify(evento("a", "ciao")));
  assert.equal(verifySignature(raw, sign(raw), secret), true);
});

test("firma errata, mancante, malformata o segreto vuoto rifiutati", () => {
  const raw = Buffer.from("{}");
  assert.equal(verifySignature(raw, "0".repeat(64), secret), false);
  assert.equal(verifySignature(raw, undefined, secret), false);
  assert.equal(verifySignature(raw, "sha256=abc", secret), false);
  assert.equal(verifySignature(raw, sign(raw), ""), false);
});

test("corpo modificato dopo la firma rifiutato", () => {
  const raw = Buffer.from('{"a":1}');
  assert.equal(verifySignature(Buffer.from('{"a":2}'), sign(raw), secret), false);
});

test("legge un evento singolo", () => {
  const [m] = parseInbound(evento("w1", "quanto costa?"));
  assert.deepEqual(m, { messageId: "w1", phoneNumberId: "PN1", from: "+393331112222", contactName: "Anna", text: "quanto costa?", type: "text" });
});

test("legge un lotto e scarta i messaggi in uscita", () => {
  const out = parseInbound({ data: [evento("w1", "uno"), evento("w2", "due", "outbound"), evento("w3", "tre")] });
  assert.deepEqual(out.map((m) => m.messageId), ["w1", "w3"]);
});

test("ignora eventi senza messaggio o senza numero", () => {
  assert.deepEqual(parseInbound({ conversation: {} }), []);
  assert.deepEqual(parseInbound(null), []);
});

test("più secret: basta che la firma corrisponda a uno", async () => {
  const { verifyAnySignature } = await import("../server/kapso.js");
  const raw = Buffer.from('{"x":1}');
  const firma = crypto.createHmac("sha256", "secret-del-379").update(raw).digest("hex");
  assert.equal(verifyAnySignature(raw, firma, ["secret-sandbox", "secret-del-379"]), true);
  assert.equal(verifyAnySignature(raw, firma, ["secret-sandbox", "altro"]), false);
  assert.equal(verifyAnySignature(raw, firma, []), false);
});
