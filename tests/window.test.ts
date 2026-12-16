import { test } from "node:test";
import assert from "node:assert/strict";
import { isWithinWindow } from "../server/window.js";

const now = new Date("2026-12-16T12:00:00Z");
const ore = (h: number) => new Date(now.getTime() - h * 3600_000);

test("finestra delle 24 ore", () => {
  assert.equal(isWithinWindow(ore(1), now), true);
  assert.equal(isWithinWindow(ore(23.9), now), true);
  assert.equal(isWithinWindow(ore(24), now), false);
  assert.equal(isWithinWindow(ore(48), now), false);
  assert.equal(isWithinWindow(null, now), false);
  assert.equal(isWithinWindow(new Date(now.getTime() + 60_000), now), false);
});
