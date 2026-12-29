// A list of steps for the app's step screen (lib/ui/steps_screen.dart): the year-end list (year-end-route.ts) and
// the move to a firm account of your own (bank-switch-route.ts). Ready-made Polish lines; each step says whether it
// is done, still to do, or just to know, by when, what to open or copy, and the one thing the app can do for you.
import type { IsoDate, Transfer } from "@ksiegowosc/domain";

export interface StepLink { label: string; url: string }
export interface StepCopy { label: string; value: string }
/** POST `path`; with `input`, the app asks for one line first and sends it as { value }; with `mail`, it opens
 * that e-mail ready to send and then sends {}; with `esign`, see there. */
export interface StepAction {
  label: string; path: string; input?: { label: string; hint: string };
  /** The phone opens this e-mail filled in (with the file attached), then POSTs `path`. */
  mail?: { to: string; subject: string; text: string; attach?: { folder: string; file: string } };
  /** The phone opens `url` inside the app and sends each file you download there to Dokumenty firmy > Z telefonu
   * (its name starting with `prefix`), then POSTs `path`; the PC page opens a tab and POSTs once you say it is saved. */
  browse?: { url: string; prefix: string };
  /** A qualified signature in mObywatel: the phone saves that file to Downloads and opens `open`, the PC opens
   * `web` (podpis zaufany); the signed PDF comes back as { pdf } (base64). */
  esign?: { folder: string; file: string; open: string; web: string };
}
/** One part of a schematic picture of a screen you cannot photograph (behind a login): `mark` is what you tap. A
 * `section` heads a group, `toggle` is a switch, `add` a plus key, `card` a box (in mBank's look: the grey info box);
 * a `text` with a value is a field you only read (with `on`, a grey list you cannot change); a `field` that is `on`
 * is a drop-down list. `help`: mBank's round "?" beside it; `focus`: the field you type in (a blue frame); `max`:
 * the most letters it takes, counted under it. In the provider's look: `avatar` is the round person key,
 * `tile` a round key with its name under it, `row` a line of a white list (its value on the
 * right, then ">"), `tab` a key of the bottom bar (`on`: the open one); a `title` and a `text` are centred. */
export interface MockPart {
  kind: "title" | "text" | "field" | "choice" | "check" | "button" | "section" | "toggle" | "add" | "card" | "avatar" | "tile" | "row" | "tab";
  label: string; value?: string; on?: boolean; mark?: boolean; help?: boolean; focus?: boolean; max?: number;
}
/** A drawn screen: its title and parts; `look` copies mBank's account form ("mbank", with its bar at `progress` per
 * cent) or the provider's phone app ("provider"); none, a plain card. */
export interface Mock { screen: string; parts: MockPart[]; look?: "mbank" | "provider"; progress?: number }
/** One page of a step-by-step guide: a photo of a public page (`shot`, GET /api/guides/<shot>) or a schematic one. */
export interface GuidePage {
  title: string; lines: string[]; shot?: string; mock?: Mock; copies?: StepCopy[]; links?: StepLink[];
}
export interface Guide { label: string; pages: GuidePage[] }
export interface Step {
  title: string;
  state: "done" | "todo" | "info";
  /** From when you can do it (none: now); the calendar (plan-route.ts) sorts by it. */
  from?: IsoDate;
  /** How long it takes, worst case (none: 15, plan-route.ts). Never more: that is what an office day has for a task, so
   * a longer one is cut into steps with a tick each. */
  minutes?: 5 | 10 | 15;
  due?: IsoDate;
  lines: string[];
  links?: StepLink[];
  copies?: StepCopy[];
  action?: StepAction;
  /** "Krok po kroku": the app shows it page by page (lib/ui/guide_screen.dart). */
  guide?: Guide;
  /** A key that opens another screen of the app: a list of steps at `path` under `title`, or the PIT-36 preview
   * (`path` "/api/pit36"). */
  open?: { label: string; path: string; title: string };
  /** The transfer to make, each field with its copy key and, on the PC, its QR code (ui/pay_screen.dart TransferCard). */
  transfer?: Transfer & { qr: string[] | null };
  /** A key that saves this file of Dokumenty firmy to the phone's (or the PC's) Downloads. */
  file?: { label: string; folder: string; file: string };
}
export interface Steps { title: string; intro: string; steps: Step[]; warnings: string[]; source: string }

const OF = ["", "stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];

/** 2027-02-22 as "22 lutego 2027". */
export const plDate = (d: string) => `${Number(d.slice(8, 10))} ${OF[Number(d.slice(5, 7))]} ${d.slice(0, 4)}`;
