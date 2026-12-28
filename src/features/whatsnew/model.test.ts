import { test } from "node:test";
import assert from "node:assert/strict";
import { LATER_MS, offerOf, whatsNew, type Later, type Offer } from "./model.ts";

const none = { offer: null, later: null, unseen: null, now: 1000 };
const ready: Offer = { version: "0.3.2", stage: "ready" };
const found: Offer = { version: "0.3.2", stage: "found" };
const later = (o: Offer): Later => ({ ...o, at: 1000 });

test("what's new: an offered update first, then unseen changes, nothing on a fresh install", () => {
  assert.equal(whatsNew(none), null);
  assert.deepEqual(whatsNew({ ...none, unseen: "0.3.1" }), { kind: "updated", version: "0.3.1" });
  assert.deepEqual(whatsNew({ ...none, offer: found }), { kind: "available", version: "0.3.2" });
  assert.deepEqual(whatsNew({ ...none, offer: ready, unseen: "0.3.1" }), { kind: "available", version: "0.3.2" });
});

test("later: quiet for a day, then the same version asks again; the next version asks at once", () => {
  assert.equal(whatsNew({ ...none, offer: ready, later: later(ready) }), null);
  assert.deepEqual(whatsNew({ ...none, offer: ready, later: later(ready), unseen: "0.3.1" }), { kind: "updated", version: "0.3.1" });
  assert.equal(whatsNew({ ...none, offer: ready, later: later(ready), now: 999 + LATER_MS }), null);
  assert.deepEqual(whatsNew({ ...none, offer: ready, later: later(ready), now: 1000 + LATER_MS }), { kind: "available", version: "0.3.2" });
  assert.deepEqual(whatsNew({ ...none, offer: { version: "0.3.3", stage: "found" }, later: later(ready) }), { kind: "available", version: "0.3.3" });
  assert.deepEqual(whatsNew({ ...none, offer: ready, later: later(ready), now: 0 }), { kind: "available", version: "0.3.2" });
});

test("later: hiding the download's notice still lets the finished download ask; after a restart it downloads again in silence", () => {
  assert.equal(whatsNew({ ...none, offer: found, later: later(found) }), null);
  assert.deepEqual(whatsNew({ ...none, offer: ready, later: later(found) }), { kind: "available", version: "0.3.2" });
  assert.equal(whatsNew({ ...none, offer: found, later: later(ready) }), null);
});

test("offer: what each phase of the updater offers", () => {
  const of = (phase: string) => offerOf({ phase, version: "0.3.2" });
  assert.deepEqual(of("available"), found);
  assert.deepEqual(of("downloading"), found);
  assert.deepEqual(of("ready"), ready);
  for (const phase of ["idle", "checking", "current", "installing", "error"]) assert.equal(of(phase), null);
  assert.equal(offerOf({ phase: "ready", version: null }), null);
});
