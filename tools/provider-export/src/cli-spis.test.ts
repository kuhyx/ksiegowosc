// cli.ts remind from 31 December: the spis z natury note on the PC and the phone, with no key (fixtures in cli-fixture.ts).
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Note } from "./phone-note";
import { cli, fakeProvider, put, useHome } from "./cli-fixture";

useHome();
test("31 December: the spis z natury to sign in mObywatel, till the accountant has it", async () => {
  const h = mkdtempSync(join(tmpdir(), "cli-spis-")), snap = join(h, ".local/share/ksiegowosc/provider/2026-12-31T08-00-00");
  put(join(h, ".config/ksiegowosc"), "tax.json", { firmStart: "2026-12-01" });
  for (const n of ["saf_v7_files.json", "income_taxes.json", "insurance_fees.json"]) put(snap, n, []);
  const run = () => cli(["remind", "0"], { home: h, client: fakeProvider(() => Response.json({})) }, "2026-12-31T09:00:00Z");
  expect((await run()).out).toStartWith("2027-01-05 Spis z natury 2026 gotowy: podpisz w mObywatelu (Koniec roku > Spis z natury)");
  // The PC's note and the phone's: the same line, no key.
  const notes: Note[] = [];
  const pc = await cli(["remind", "0"], { home: h, client: fakeProvider(() => Response.json({})), note: (n) => (notes.push(n), "kept"), which: (b) => `/usr/bin/${b}` },
    "2026-12-31T09:00:00Z");
  expect([notes[0]!.body, notes[0]!.actions]).toEqual(["2027-01-05 Spis z natury 2026 gotowy: podpisz w mObywatelu (Koniec roku > Spis z natury)", undefined]);
  expect(pc.spawned[0]!.slice(0, 4)).toEqual(["notify-send", "-u", "normal", "Księgowość: do zrobienia"]);
  expect(pc.spawned[0]![4]).toStartWith("2027-01-05 Spis z natury 2026 gotowy: podpisz w mObywatelu");
  // Signed, but the mail did not go: the note stays and names the step's key.
  put(join(h, ".local/share/ksiegowosc/documents"), "spis-z-natury-2026-12-31-podpisany.pdf", "%PDF");
  expect((await run()).out).toStartWith("2027-01-05 Spis z natury 2026 podpisany, ale nie wysłany: Koniec roku > Spis z natury > Wyślij do księgowej");
  put(join(h, ".config/ksiegowosc"), "accountant.json", { email: "k@biuro.pl", spis: { 2026: "2026-12-31" } });
  const r = await run();
  writeFileSync(join(h, ".config/ksiegowosc/accountant.json"), "{bad");
  const bad = await run();
  rmSync(h, { recursive: true, force: true });
  expect(r.out).toBe("nothing due in the next days");
  expect(bad.out).toStartWith("2027-01-05 Spis z natury 2026 podpisany, ale nie wysłany");
});
