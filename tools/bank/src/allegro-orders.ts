// The saved Allegro orders (docs/spending.md): new ones added from the copied page, and the morning note when none come.
// Another app can read the file.
import { existsSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Order, mergeOrders, parseAllegro } from "./allegro";
import { paths, readJ, save } from "./io";

const ordersOf = (home: string): Order[] => (existsSync(paths(home).allegro) ? readJ(paths(home).allegro) : []);

/** `bank allegro` and the browser's extension (allegro-host.ts): the orders in the copied page added to the saved ones (0600). */
export function importAllegro(home: string, text: string): { found: number; added: number; orders: number } {
  const found = parseAllegro(text);
  if (!found.length) throw new Error("no Allegro orders in the text: copy the whole page allegro.pl/moje-allegro/zakupy/kupione (Ctrl+A, Ctrl+C)");
  const m = mergeOrders(ordersOf(home), found);
  save(paths(home).allegro, m.orders);
  rmSync(join(dirname(paths(home).allegro), "note.txt"), { force: true });
  return { found: found.length, added: m.added, orders: m.orders.length };
}

/**
 * The daily fetch: once the last import (orders.json's time) is over 30 days old, a line for the morning note in
 * allegro/note.txt (remind reads it); fresh, or no orders ever, no note. The extension (allegro-ext) and allegro-hidden.ts refresh it daily, so a note means it stopped (logged out of Allegro).
 */
export function allegroNote(home: string, now: number): string | undefined {
  const P = paths(home).allegro, note = join(dirname(P), "note.txt");
  const days = existsSync(P) ? Math.floor((now - statSync(P).mtimeMs) / 86_400_000) : 0;
  if (days <= 30) return void rmSync(note, { force: true });
  const line = `allegro: no new orders for ${days} days (the browser logged out of Allegro?); log in there, or copy the page Kupione (Ctrl+A, Ctrl+C) to a file and run: ksiegowosc bank allegro FILE`;
  writeFileSync(note, `${line}\n`, { mode: 0o600 });
  return line;
}
