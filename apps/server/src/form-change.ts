// The change to ryczałt, from the day you sent it in CEIDG ("Wysłany" in the step "Forma w YYYY") to the day your
// accountant knows: the server looks in Gmail each 15 minutes for CEIDG's answer, and once it confirms, sends the
// accountant the mail of `formMail` by itself (smtp.ts), once. A mail of CEIDG that does not clearly confirm sends
// nothing: you get a note to read it, and "Przyjęty" in the step sends the mail. form-change.json keeps it by year.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import type { IsoDate } from "@ksiegowosc/domain";
import { PROVIDER } from "@ksiegowosc/provider-export/provider";
import { readAccountant } from "./accountant";
import { type Gmail, hits } from "./ade-mail";
import { remanentFirm } from "./remanent";
import type { Mail } from "./smtp";
import { plDate } from "./steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The days: you sent it, CEIDG confirmed it, the accountant got the mail. `read`: a mail of CEIDG that you must read
 *  yourself. `error`: why the mail to the accountant did not go at the last try. */
export interface FormChange { filed: string; accepted?: string; told?: string; read?: { id: string; day: string; subject: string }; error?: string }
export type FormChanges = Record<string, FormChange>;

const fileOf = (config: string) => join(config, "form-change.json");
export const readFormChanges = (config: string): FormChanges =>
  existsSync(fileOf(config)) ? JSON.parse(readFileSync(fileOf(config), "utf8")) as FormChanges : {};
const save = (config: string, year: number, c: FormChange): void =>
  writeFileSync(fileOf(config), `${JSON.stringify({ ...readFormChanges(config), [year]: c }, null, 2)}\n`, { mode: 0o600 });

const YES = /(wnios\S*|wpis\S*|zmian\S*|działalnoś\S*)[^.]{0,80}?(poprawnie|pomyślnie|przyjęt|zarejestrowan|zaktualizowan|wprowadzon|wpłyn|złożon)|dokonanego wpisu/i;
const NO = /odrzuc|odmow|odmów|niepoprawn|nieprawidłow|negatywn|błęd|błąd|nie został|nie może|wezwani|wzywa|uzupełni/i;

/** Does this mail of CEIDG clearly say that it has the change? */
export const confirms = (mail: string): boolean => YES.test(mail) && !NO.test(mail);

const subjectOf = (year: number) => `Ryczałt od 1 stycznia ${year}`;

/** The mail to the accountant, as the step shows it and as it goes. */
export function formMail(account: any, year: number, c: FormChange): { subject: string; text: string } {
  const firm = remanentFirm(account);
  return {
    subject: `${subjectOf(year)} (${firm.name}, NIP ${firm.nip})`,
    text: ["Dzień dobry,", "", `potwierdzam zmianę formy opodatkowania: od 1 stycznia ${year} rozliczam się ryczałtem od przychodów `
      + `ewidencjonowanych, stawka 12%. Wniosek o zmianę wpisu złożyłem w CEIDG ${plDate(c.filed)}`
      + `${c.accepted ? `, a CEIDG potwierdził go ${plDate(c.accepted)}` : ""}.`, "",
      `Proszę o przełączenie formy opodatkowania na ryczałt w ${PROVIDER.name} od 1 stycznia ${year} i o ustawienie domyślnej stawki 12%, `
      + "żebym mógł ją wybrać na fakturze za styczeń.", "", "Pozdrawiam", firm.owner].join("\n"),
  };
}

export interface FormWatch {
  load: () => Promise<{ account: any }>; today: () => IsoDate; config: string; gmail: Gmail;
  send: (m: Mail) => Promise<void>; tell: (line: string) => void;
}

/** CEIDG's answer since the day you sent the change: the first mail that confirms it, else the newest one to read. */
async function answer(gmail: Gmail, c: FormChange): Promise<Pick<FormChange, "accepted" | "read">> {
  const found = hits(await gmail(["search", `from:(ceidg.gov.pl OR biznes.gov.pl) after:${c.filed.replaceAll("-", "/")}`, "-n", "10"]))
    .filter((h) => h.day >= c.filed).reverse(); // Gmail lists the newest first
  let read: FormChange["read"];
  for (const h of found) {
    const mail = await gmail(["read", h.id]);
    const own = /^From:.*[@.]ceidg\.gov\.pl/im.test(mail), yes = confirms(mail);
    if (own && yes) return { accepted: h.day };
    // biznes.gov.pl sends news too: its yes is for you to read, only CEIDG's own one mails the accountant.
    if (own || yes) read = { id: h.id, day: h.day, subject: h.subject };
  }
  return read ? { read } : {};
}

/** The mail to the accountant, once: not when Gmail's Sent has it already. */
async function mailOffice(x: FormWatch, year: number, c: FormChange): Promise<void> {
  const to = readAccountant(x.config).email;
  try {
    if (!to) throw new Error("brak adresu biura: wpisz go w kroku „Biuro”");
    const [sent] = hits(await x.gmail(["search", `in:sent to:${to} subject:"${subjectOf(year)}"`, "-n", "1"]));
    if (!sent) await x.send({ to, ...formMail((await x.load()).account, year, c) });
    const { error: _, read: __, ...rest } = c;
    save(x.config, year, { ...rest, told: sent?.day ?? x.today() });
    x.tell(`CEIDG potwierdził ryczałt od 1 stycznia ${year}. Mail do biura wysłany (${to}).`);
  } catch (e) {
    const error = (e as Error).message;
    save(x.config, year, { ...c, error });
    if (error !== c.error) x.tell(`CEIDG potwierdził ryczałt, ale mail do biura nie wyszedł: ${error}. Spróbuję znowu za 15 minut.`);
  }
}

const going = new Map<string, Promise<void>>();

/** One look at a time: the timer and the step's key can meet, and the accountant must get one mail. */
export function lookForm(x: FormWatch): Promise<void> {
  const run = going.get(x.config);
  if (run) return run;
  const p = look(x).finally(() => going.delete(x.config));
  going.set(x.config, p);
  return p;
}

async function look(x: FormWatch): Promise<void> {
  const year = Number(x.today().slice(0, 4)), c = readFormChanges(x.config)[year];
  if (!c || c.told) return;
  if (c.accepted) return mailOffice(x, year, c);
  let a: Pick<FormChange, "accepted" | "read">;
  try {
    a = await answer(x.gmail, c);
  } catch {
    return; // no network: at the next look
  }
  if (a.accepted) {
    const now = { ...c, ...a };
    save(x.config, year, now);
    return mailOffice(x, year, now);
  }
  if (a.read && a.read.id !== c.read?.id) {
    save(x.config, year, { ...c, read: a.read });
    x.tell(`Forma w ${year}: CEIDG napisał „${a.read.subject}”. Przeczytaj ten mail: nie widzę w nim potwierdzenia, więc biuro jeszcze nic nie dostało.`);
  }
}

/** A look now and each 15 minutes. */
export function watchForm(x: FormWatch, every = 15 * 60_000): Promise<void> {
  setInterval(() => void lookForm(x), every).unref();
  return lookForm(x);
}

export const FILED = "/api/year-end/form/filed", ACCEPTED = "/api/year-end/form/accepted";

/** After the session guard: "Wysłany" (you sent the change) and "Przyjęty" (you read CEIDG's mail: it took it). */
export function formChangeRoute(app: Hono, x: FormWatch): void {
  app.post(FILED, (c) => {
    const today = x.today(), year = Number(today.slice(0, 4));
    if (!readFormChanges(x.config)[year]) save(x.config, year, { filed: today });
    void lookForm(x);
    return c.json({ said: "Zapisane. Gdy CEIDG potwierdzi, mail do biura wyjdzie sam." });
  });
  app.post(ACCEPTED, async (c) => {
    const year = Number(x.today().slice(0, 4)), was = readFormChanges(x.config)[year];
    if (!was) return c.json({ error: "Najpierw „Wysłany”." }, 400);
    await going.get(x.config);
    const now = readFormChanges(x.config)[year]!;
    if (!now.accepted) save(x.config, year, { ...now, accepted: now.read?.day ?? x.today() });
    await lookForm(x);
    const end = readFormChanges(x.config)[year]!;
    return end.told ? c.json({ said: "Mail do biura wysłany." }) : c.json({ error: `Mail nie wyszedł: ${end.error}` }, 400);
  });
}
