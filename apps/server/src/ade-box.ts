// What the firm's e-Doręczenia box itself shows (ade-box.json in ~/.local/share/ksiegowosc): each letter with its
// number (PPSA-E-…, as Poczta Polska's mail names it), sender, subject, when sent and when opened ("Data
// otrzymania"), and its file in Dokumenty firmy. Gmail cannot tell an opened letter from an unopened one; this can,
// so a letter the box shows opened drops out of the step and the daily note.
import { existsSync, readFileSync } from "node:fs";

export interface BoxLetter { id: string; from: string; subject: string; sent: string; received?: string; file?: string }
export interface AdeBox { at: string; ade: string; letters: BoxLetter[] }

export const readAdeBox = (file: string): AdeBox | null => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as AdeBox : null;

/** The numbers of the letters the box shows opened. */
export const openedIds = (b: AdeBox | null | undefined): Set<string> => new Set((b?.letters ?? []).filter((l) => l.received).map((l) => l.id));
