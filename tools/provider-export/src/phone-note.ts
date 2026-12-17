// Phone notes (docs/push.md). `remind` keeps its note in ~/.local/share/ksiegowosc/note.json, and the Android app
// fetches it itself, a few times a day, from this PC's server (GET /api/note with the phone's own key). No push
// service, no relay and no other app on the phone. Only this PC's own phone reads the note: nothing goes to the provider,
// the bank or any office.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** A button on the note: the phone POSTs `path` (only under /api/note/act/) with its key and shows the answer. */
export interface NoteAction { label: string; path: string }
export interface Note { title: string; body: string; urgent: boolean; actions?: NoteAction[] }
/** The kept note: the day `remind` made it and an id, so the phone shows each note only once. */
export interface Kept extends Note { day: string; id: string }

/** How many phone keys (phones or app installs) are kept; the oldest goes first. */
export const MAX_PHONES = 5;
/** A long note is cut: Android shows a few lines, and the app has the rest. */
export const MAX_BODY = 3000;

function write(file: string, j: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(j, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, file);
}

function read(file: string): Record<string, unknown> | null {
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return j && typeof j === "object" ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Keeps the note for the phone; a line for the log. */
export function saveNote(file: string, n: Note, day: string): string {
  const body = n.body.length > MAX_BODY ? n.body.slice(0, MAX_BODY - 1) + "…" : n.body;
  const id = createHash("sha256").update(`${day}\n${n.title}\n${body}`).digest("hex").slice(0, 16);
  write(file, { title: n.title, body, urgent: n.urgent, ...(n.actions?.length ? { actions: n.actions } : {}), day, id } satisfies Kept);
  return `phone: note kept for the app (${file})`;
}

export function readNote(file: string): Kept | null {
  const j = read(file);
  if (!j || typeof j.title !== "string" || typeof j.body !== "string" || typeof j.day !== "string" || typeof j.id !== "string") return null;
  const actions = (Array.isArray(j.actions) ? j.actions as NoteAction[] : [])
    .filter((a) => typeof a?.label === "string" && typeof a.path === "string" && a.path.startsWith("/api/note/act/"));
  return { title: j.title, body: j.body, urgent: j.urgent === true, ...(actions.length ? { actions } : {}), day: j.day, id: j.id };
}

interface Phone { hash: string; added: string }
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function phones(file: string): Phone[] {
  const list = read(file)?.phones;
  return Array.isArray(list) ? (list as Phone[]).filter((p) => typeof p?.hash === "string" && /^[0-9a-f]{64}$/.test(p.hash)) : [];
}

/** A new key for one phone; only its hash is kept. Returns the key (the phone keeps it) and how many are kept. */
export function newPhone(file: string, now: Date): { key: string; phones: number } {
  const key = randomBytes(32).toString("base64url");
  const list = [{ hash: sha(key), added: now.toISOString() }, ...phones(file)].slice(0, MAX_PHONES);
  write(file, { phones: list });
  return { key, phones: list.length };
}

export function knownPhone(file: string, key: string): boolean {
  const h = Buffer.from(sha(key), "hex");
  return phones(file).some((p) => timingSafeEqual(Buffer.from(p.hash, "hex"), h));
}
