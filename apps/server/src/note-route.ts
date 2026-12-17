// Phone notes (docs/push.md), the app fetching them itself:
//   POST /api/note/phone (signed in): a new key for this phone (tools/provider-export/src/phone-note.ts keeps its hash);
//   GET /api/note (the key as "Authorization: Bearer"): the note `remind` kept last, or null.
// The GET runs in the background on the phone, where no passkey session lives, so it takes the key instead and is
// mounted before the session guard. The key reads this one note and nothing else.
import type { Hono } from "hono";
import { knownPhone, newPhone, readNote } from "@ksiegowosc/provider-export/phone-note";

export interface NoteFiles { note: string; phones: string }

/** Before the session guard: the phone's background check. */
export function noteRoute(app: Hono, f: NoteFiles | undefined): void {
  app.get("/api/note", (c) => {
    if (!f) return c.json({ error: "phone notes are off" }, 503);
    const key = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1];
    if (!key || !knownPhone(f.phones, key)) return c.json({ error: "unknown phone" }, 401);
    return c.json({ note: readNote(f.note) });
  });
}

/** After the session guard: a signed-in app asks for its key. */
export function phoneRoute(app: Hono, f: NoteFiles | undefined, now: () => Date = () => new Date()): void {
  app.post("/api/note/phone", (c) => {
    if (!f) return c.json({ error: "phone notes are off" }, 503);
    return c.json(newPhone(f.phones, now()));
  });
}
