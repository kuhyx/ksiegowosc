// phone-note.ts: the kept note and the phone keys, in a temp folder.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_BODY, MAX_PHONES, knownPhone, newPhone, readNote, saveNote } from "./phone-note";

const temp = () => mkdtempSync(join(tmpdir(), "ks-note-"));

test("a note is kept privately with a stable id; a long body is cut; a bad file reads as none", () => {
  const dir = temp(), file = join(dir, "sub/note.json");
  try {
    expect(readNote(file)).toBeNull();
    expect(saveNote(file, { title: "T", body: "a\nb", urgent: true }, "2026-12-10")).toBe(`phone: note kept for the app (${file})`);
    const n = readNote(file)!;
    expect(n).toEqual({ title: "T", body: "a\nb", urgent: true, day: "2026-12-10", id: expect.stringMatching(/^[0-9a-f]{16}$/) });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    saveNote(file, { title: "T", body: "a\nb", urgent: true }, "2026-12-10");
    expect(readNote(file)!.id).toBe(n.id);
    saveNote(file, { title: "T", body: "a\nb", urgent: false }, "2026-12-11");
    expect(readNote(file)!.id).not.toBe(n.id);
    expect(readNote(file)!.urgent).toBe(false);
    saveNote(file, { title: "T", body: "x".repeat(MAX_BODY + 5), urgent: false }, "2026-12-11");
    expect(readNote(file)!.body).toBe("x".repeat(MAX_BODY - 1) + "…");
    // A button: kept, and read back only under /api/note/act/.
    const act = { label: "Podpisz", path: "/api/note/act/spis" };
    saveNote(file, { title: "T", body: "b", urgent: false, actions: [act] }, "2026-12-31");
    expect(readNote(file)!.actions).toEqual([act]);
    saveNote(file, { title: "T", body: "b", urgent: false, actions: [] }, "2026-12-31");
    expect(readNote(file)!.actions).toBeUndefined();
    writeFileSync(file, JSON.stringify({ title: "T", body: "b", day: "d", id: "i", actions: [null, { label: "x", path: "/api/books" }, act] }));
    expect(readNote(file)!.actions).toEqual([act]);
    writeFileSync(file, JSON.stringify({ title: "T", body: "b", day: "d" }));
    expect(readNote(file)).toBeNull();
    writeFileSync(file, "null");
    expect(readNote(file)).toBeNull();
    writeFileSync(file, "{broken");
    expect(readNote(file)).toBeNull();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("phone keys: only hashes are kept, the newest MAX_PHONES, bad entries skipped", () => {
  const dir = temp(), file = join(dir, "phones.json");
  try {
    expect(knownPhone(file, "nothing yet")).toBe(false);
    const a = newPhone(file, new Date("2026-12-10T10:00:00Z"));
    expect(a.phones).toBe(1);
    expect(a.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(readFileSync(file, "utf8")).not.toContain(a.key);
    expect(knownPhone(file, a.key)).toBe(true);
    expect(knownPhone(file, a.key + "x")).toBe(false);
    const keys = Array.from({ length: MAX_PHONES }, () => newPhone(file, new Date()).key);
    expect(knownPhone(file, a.key)).toBe(false);
    expect(keys.every((k) => knownPhone(file, k))).toBe(true);
    writeFileSync(file, JSON.stringify({ phones: [{ hash: "zz" }, null, { hash: "g".repeat(64) }] }));
    expect(knownPhone(file, keys[0]!)).toBe(false);
    expect(newPhone(file, new Date()).phones).toBe(1);
    writeFileSync(file, JSON.stringify({ phones: "no" }));
    expect(knownPhone(file, keys[0]!)).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
