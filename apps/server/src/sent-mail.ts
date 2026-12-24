// Did the year-end reply to the accountant leave your Gmail? However it went (the app's "Otwórz gotowy e-mail", or
// written by hand), Gmail's Sent has it: to the accountant's address, "Koniec roku YYYY" in the subject, not the spis's own mail
// ("…: spis z natury", remanent-send.ts). Read only, with gmail_mcp.py (ade-mail.ts gmailCli), in the background at
// most once an hour until found; the day goes in accountant.json `sent`, which the step "E-mail do biura rachunkowego"
// (accountant.ts) reads on the next load.
import { type Gmail, hits } from "./ade-mail";
import { readAccountant, saveAccountant } from "./accountant";

/** The day the first such mail went, or undefined. */
export async function findSent(gmail: Gmail, to: string, year: number): Promise<string | undefined> {
  const found = hits(await gmail(["search", `in:sent to:${to} subject:"Koniec roku ${year}"`, "-n", "10"]))
    .filter((h) => !/spis z natury/i.test(h.subject));
  return found.at(-1)?.day; // Gmail lists the newest first
}

const HOUR = 3_600_000;
let running = false, tried = 0;

/** Looks in Gmail's Sent for `year`'s reply, unless known, with no address, asked within the hour or asking now. */
export async function refreshSent(config: string, year: number, gmail: Gmail, now = Date.now()): Promise<void> {
  const a = readAccountant(config);
  if (running || !a.email || a.sent?.[String(year)] || now - tried < HOUR) return;
  running = true;
  tried = now;
  try {
    const day = await findSent(gmail, a.email, year);
    if (day) {
      const b = readAccountant(config);
      saveAccountant(config, { ...b, sent: { ...b.sent, [year]: day } });
    }
  } catch {
    // no app password or no network: try again in an hour
  } finally {
    running = false;
  }
}
