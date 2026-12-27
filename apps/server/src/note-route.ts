// Phone notes (docs/push.md), the app fetching them itself:
//   POST /api/note/phone (signed in): a new key for this phone (tools/provider-export/src/phone-note.ts keeps its hash);
//   GET /api/note (the key as "Authorization: Bearer"): the note `remind` kept last, or null;
//   GET /api/note/calendar (the same key): what /api/due and /api/plan say, for the phone's calendar.
// The GETs run in the background on the phone, where no passkey session lives, so they take the key instead and are
// mounted before the session guard. The key reads the note and these two lists, and nothing else.
import type { Context, Hono } from "hono";
import { knownPhone, newPhone, readNote } from "@ksiegowosc/provider-export/phone-note";

export interface NoteFiles { note: string; phones: string }

/** Asks one of this server's own GET routes as a signed-in app would. */
export type Ask = (path: string) => Response | Promise<Response>;

/** Before the session guard: the phone's background check. */
export function noteRoute(app: Hono, f: NoteFiles | undefined, ask: Ask): void {
  const refused = (c: Context) => {
    if (!f) return c.json({ error: "phone notes are off" }, 503);
    const key = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1];
    return key && knownPhone(f.phones, key) ? undefined : c.json({ error: "unknown phone" }, 401);
  };
  app.get("/api/note", (c) => refused(c) ?? c.json({ note: readNote(f!.note) }));
  app.get("/api/note/calendar", async (c) => {
    const no = refused(c);
    if (no) return no;
    c.header("Cache-Control", "no-store");
    // The app's own questions (api.dart, offline_sync.dart), so both make the same events. Half of them would take the
    // other half's events out of the calendar: both, or an error.
    const [due, plan] = await Promise.all([ask("/api/due?days=90"), ask("/api/plan")]);
    if (!due.ok || !plan.ok) return c.json({ error: "the lists are not ready" }, 503);
    return c.json({ due: await due.json(), plan: await plan.json() });
  });
}

/** After the session guard: a signed-in app asks for its key. */
export function phoneRoute(app: Hono, f: NoteFiles | undefined, now: () => Date = () => new Date()): void {
  app.post("/api/note/phone", (c) => {
    if (!f) return c.json({ error: "phone notes are off" }, 503);
    return c.json(newPhone(f.phones, now()));
  });
}
