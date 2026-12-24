// Linking Google Drive once (docs/backup.md). rclone's shared Google client is blocked by Google's sign-in
// limit and is being retired in 2026, so the link uses a Google client of your own (a "Desktop app" client
// in a Google Cloud project). The tool finds its JSON in ~/Downloads, so all you do is click in Google.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Rclone, gdrive } from "./offsite";

export type RemoteConf = Record<string, string>;
export type Client = { client_id: string; client_secret?: string; project?: string };

export function remotes(run: Rclone): Record<string, RemoteConf> {
  return JSON.parse(run(["config", "dump"]) || "{}");
}

/** A remote the blocked Google login left behind has no token: it can't be used. */
export function loggedIn(r?: RemoteConf): boolean {
  if (!r) return false;
  return r.type === "drive" ? !!r.token : true;
}

/** The newest Google "Desktop app" client JSON in a folder (Google names it client_secret_*.json); others skipped. */
export function findClient(dir: string): Client | undefined {
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((f) => /^client_secret_.*\.json$/.test(f)).map((f) => join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const file of files) {
    const c = clientFile(file);
    if (c) return c;
  }
  return undefined;
}

/** A Google "Desktop app" client JSON (Google's own format), or undefined. */
export function clientFile(file: string): Client | undefined {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")).installed;
    // A Desktop client lists redirect_uris; an Android or iOS one has none and no secret: rclone can't use it.
    if (v?.client_id && Array.isArray(v.redirect_uris)) return { client_id: v.client_id, client_secret: v.client_secret || undefined, project: v.project_id };
  } catch {}
  return undefined;
}

/** Desktop clients your other apps already keep, secret included ("googleClientFiles" in backup.json, paths under home): reusing one skips the console. */
export function knownClientFiles(home: string): string[] {
  const file = join(home, ".config/ksiegowosc/backup.json");
  const list: string[] = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).googleClientFiles ?? []) : [];
  return list.map((f) => join(home, f));
}
const withSecret = (c?: Client) => (c?.client_secret ? c : undefined);

export function readClient(file: string): Client | undefined {
  if (!existsSync(file)) return undefined;
  const v = JSON.parse(readFileSync(file, "utf8"));
  return v.client_id && v.client_secret ? v : undefined;
}

export function saveClient(file: string, c: Client): void {
  writeFileSync(file, JSON.stringify({ client_id: c.client_id, client_secret: c.client_secret, project: c.project }, null, 2) + "\n", { mode: 0o600 });
}

// The restore line: the backup key and the Google client in one string for your password manager, so a
// new PC needs one paste. It is as secret as the key itself.
const PREFIX = "ksiegowosc1:";
export function restoreLine(key: string, c?: Client): string {
  const j = { k: key.trim(), ...(c?.client_secret ? { i: c.client_id, s: c.client_secret } : {}) };
  return PREFIX + Buffer.from(JSON.stringify(j)).toString("base64url");
}
export function parseRestoreLine(s: string): { key: string; client?: Client } {
  const t = s.trim();
  if (!t.startsWith(PREFIX)) return { key: t };
  const j = JSON.parse(Buffer.from(t.slice(PREFIX.length), "base64url").toString());
  return { key: j.k, client: j.i ? { client_id: j.i, client_secret: j.s } : undefined };
}

export const GOOGLE_STEPS = `Google Drive needs a Google client of your own (about 10 minutes, once). In the browser tabs that open:
  1. Make a project:          https://console.cloud.google.com/projectcreate  (name: ksiegowosc)
  2. Turn on the Drive API:   https://console.cloud.google.com/apis/library/drive.googleapis.com  -> Enable
  3. Set up the login screen: https://console.cloud.google.com/auth/overview  -> Get started:
     app name ksiegowosc, your email, audience External
  4. Publish it:              https://console.cloud.google.com/auth/audience  -> Publish app
     (left in Testing, the login stops working after 7 days)
  5. Make the client:         https://console.cloud.google.com/auth/clients  -> Create client,
     type Desktop app -> Download JSON (into ~/Downloads)
     ("limit of 36 OAuth clients" means that project is full: make a new project in step 1)
The tool waits here and goes on by itself when the JSON lands in ~/Downloads.`;

export const STEP_URLS = ["https://console.cloud.google.com/projectcreate", "https://console.cloud.google.com/apis/library/drive.googleapis.com",
  "https://console.cloud.google.com/auth/overview", "https://console.cloud.google.com/auth/audience", "https://console.cloud.google.com/auth/clients"];

/** The client's own page, in its own project (the console opens the last project you used otherwise). */
export const clientPage = (c: Client) =>
  `https://console.cloud.google.com/auth/clients/${encodeURIComponent(c.client_id)}${c.project ? `?project=${encodeURIComponent(c.project)}` : ""}`;

export type Io = { say: (s: string) => void; askHidden: (p: string) => string; open: (url: string) => void; sleep: (ms: number) => void };

/** Makes the Google Drive remote unless a working one exists. Returns the client used (for the restore line). */
export function linkGoogle(cfgDir: string, downloads: string, io: Io, run: Rclone, given?: Client, known: string[] = []): Client | undefined {
  const all = remotes(run);
  const file = join(cfgDir, "gdrive-client.json");
  const GDRIVE = gdrive(cfgDir).name;
  if (loggedIn(all[GDRIVE])) return readClient(file);
  if (all[GDRIVE]) (run(["config", "delete", GDRIVE]), io.say("removed the Google link the blocked login left half-made"));
  const reused = known.map(clientFile).find(withSecret);
  let c = given ?? readClient(file) ?? withSecret(findClient(downloads)) ?? reused ?? findClient(downloads);
  if (c && c === reused) io.say(`reusing the Google client another app of yours already keeps (${known.find((f) => clientFile(f)?.client_id === c!.client_id)}); keep it in the console`);
  if (!c) {
    io.say(GOOGLE_STEPS);
    for (const u of STEP_URLS) io.open(u);
    for (let i = 0; i < 1800 && !c; i++) (io.sleep(2000), (c = findClient(downloads)));
    if (!c) throw new Error("no client_secret_*.json came into ~/Downloads in an hour; run it again when you have it");
  }
  if (c.project) io.say(`using the Google client of project "${c.project}"`);
  if (!c.client_secret) {
    const page = clientPage(c);
    io.say(`This JSON has no secret (Google shows it only once). On the client's page that opens now:\n  ${page}\n` +
      `find "Client secrets" (right side), click "+ Add secret", then copy the new secret (the copy icon) and paste it here.\n` +
      `"You need additional access" means another Google account owns that project: switch to it (avatar, top right).`);
    io.open(page);
    c = { ...c, client_secret: io.askHidden("Client secret (hidden): ") };
    if (!/^[\w-]{10,}$/.test(c.client_secret!)) throw new Error("that does not look like a client secret");
  }
  saveClient(file, c);
  io.say("A browser opens: log in to Google and allow ksiegowosc. It sees only the files it makes, not the rest of your Drive.\n" +
    "The account you allow there is the Drive that keeps the packs (any account; the project's owner need not be the same).");
  run(["config", "create", GDRIVE, "drive", "scope=drive.file", `client_id=${c.client_id}`, `client_secret=${c.client_secret}`], true);
  if (!loggedIn(remotes(run)[GDRIVE])) throw new Error("the Google login did not finish");
  return c;
}
