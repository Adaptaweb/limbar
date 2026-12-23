import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClipItem } from "../../platform/clipboard";
import { clipLine, findClips, newestClip } from "./find.ts";

const clip = (id: number, text: string, more: Partial<ClipItem> = {}): ClipItem => ({ id, kind: "text", text, thumbnail: null, folders: 0, copiedAt: id, pinned: false, ...more });
const kind = (k: ClipItem["kind"]) => (k === "image" ? "Image" : "Text");
const ids = (items: ClipItem[]) => items.map((i) => i.id);
const LIST = [clip(4, "Factura de octubre"), clip(3, "10 × 10", { kind: "image" }), clip(2, "npm run dev", { pinned: true }), clip(1, "factura\nfinal")];

test("nothing typed shows every copy, the pins first", () => {
  assert.deepEqual(ids(findClips(LIST, " ", new Set(), kind)), [2, 4, 3, 1]);
});

test("every word counts, in any order and case; a kind's name finds its copies, and so does Rust's look at the whole text", () => {
  assert.deepEqual(ids(findClips(LIST, "FINAL factura", new Set(), kind)), [1]);
  assert.deepEqual(ids(findClips(LIST, "image", new Set(), kind)), [3]);
  assert.deepEqual(ids(findClips(LIST, "zzz", new Set([4]), kind)), [4]);
});

test("Enter pastes the newest copy, also under the pins", () => {
  assert.equal(newestClip(findClips(LIST, "", new Set(), kind)), 1);
  assert.equal(newestClip([]), -1);
});

test("a copy's line has no breaks", () => assert.equal(clipLine({ text: "  a\n\n b\t c " }), "a b c"));
