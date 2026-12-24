// The saved Allegro orders and their morning note, in a temp home with a made-up page.
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PAGE } from "./fake-allegro";
import { allegroNote, importAllegro } from "./allegro-orders";

const NOW = Date.parse("2026-12-18T09:00:00Z");
const home = () => mkdtempSync(join(tmpdir(), "ks-allegro-"));

test("importAllegro: new orders added once, saved private; a page with none is an error", () => {
  const h = home();
  expect(importAllegro(h, PAGE)).toEqual({ found: 4, added: 4, orders: 4 });
  expect(importAllegro(h, PAGE)).toEqual({ found: 4, added: 0, orders: 4 });
  expect(statSync(join(h, ".local/share/ksiegowosc/allegro/orders.json")).mode & 0o777).toBe(0o600);
  expect(() => importAllegro(h, "hello")).toThrow(/no Allegro orders/);
});

test("allegroNote: none with no orders or a paste within 30 days; then a line in the note; a paste removes it", () => {
  const h = home(), note = join(h, ".local/share/ksiegowosc/allegro/note.txt"), orders = join(h, ".local/share/ksiegowosc/allegro/orders.json");
  const now = NOW, at = (t: number) => utimesSync(orders, new Date(t), new Date(t));
  expect(allegroNote(h, now)).toBeUndefined();
  importAllegro(h, PAGE);
  at(now);
  expect(allegroNote(h, now + 30 * 86_400_000)).toBeUndefined();
  expect(existsSync(note)).toBe(false);
  expect(allegroNote(h, now + 31 * 86_400_000)).toMatch(/^allegro: no new orders for 31 days \(the browser logged out of Allegro\?\); log in there, or copy the page Kupione .* run: ksiegowosc bank allegro FILE$/);
  expect(readFileSync(note, "utf8")).toMatch(/31 days .*\n$/);
  expect(statSync(note).mode & 0o777).toBe(0o600);
  at(now - 40 * 86_400_000);
  importAllegro(h, PAGE);
  expect(existsSync(note)).toBe(false);
});
