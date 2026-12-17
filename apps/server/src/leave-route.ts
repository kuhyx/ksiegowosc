// GET /api/leave-provider: "Odejście od biura" as the app's step screen (lib/ui/steps_screen.dart): the five points of
// the cutover gate (tools/test-month gate.ts), then the notice to the provider and the clean-up after it. Each step still to
// do has a "Krok po kroku" guide: photos of public pages (guide-pictures.ts: the provider's help, e-Urząd Skarbowy, eZUS,
// KSeF) and schematic screens for what is behind a login. The bank point opens "Zmiana konta firmowego" itself.
// POST /api/leave-provider/<pit36|cancelled|cleaned>: notes today in gate.json, as `gate-cli.ts confirm` does.
// The provider's terms as read on 2026-12-12 and 13 (its help pages and terms of service, v2): the yearly PIT
// is an extra service at its own price, so we file our own (step 2: pit36-file.ts, "Wysłałem PIT-36" goes to
// /api/pit36/filed); a notice runs one month to the month's end, the month you send it in is the last one booked,
// and you keep the app until the end of the next one. Session only, never cached.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Hono } from "hono";
import { type IsoDate, addMonths, periodOf } from "@ksiegowosc/domain";
import { type Confirms, cleanStreak } from "@ksiegowosc/test-month/gate";
import { PROVIDER_APP, type LeaveFacts, cancelGuide, cleanupGuide, lastDay, monthName, monthsGuide, term } from "./leave-guides";
import { type Step, type Steps, plDate } from "./steps";

export type { LeaveFacts };

export interface LeaveDeps {
  facts: () => Promise<Omit<LeaveFacts, "confirms" | "today">>;
  /** gate.json, the days you noted by hand (tools/test-month gate-cli.ts CONFIRMS). */
  confirms: string;
  today: () => IsoDate;
}

export function leaveOf(f: LeaveFacts): Steps {
  const p = (n: number) => f.points.find((x) => x.n === n);
  const ok = (n: number) => !!p(n)?.ok, st = (done: boolean): Step["state"] => (done ? "done" : "todo");
  const streak = cleanStreak(f.months), diffs = f.months.filter((m) => m.state === "diff").map((m) => m.period);
  const due = `${f.firstYear + 1}-04-30` as IsoDate, gateOk = [1, 2, 3, 4, 5].every(ok);
  const c = f.confirms, last = c.cancelled ? periodOf(c.cancelled) : undefined;
  // The calendar's days: the notice once points 1–5 are done (today, or when the PIT-36 can go), the clean-up once
  // The provider's last month is filed (the first day of the month after the next).
  const noticeFrom = gateOk ? f.today : !ok(2) ? f.pit36?.from : undefined;
  const endMonth = last ?? (noticeFrom ? periodOf(noticeFrom) : undefined);
  const cleanFrom = endMonth ? (`${addMonths(endMonth, 2)}-01` as IsoDate) : undefined;
  const steps: Step[] = [
    { title: "3 czyste miesiące z rzędu obok biura", state: st(ok(1)), lines: [
      streak.length ? `Czyste z rzędu: ${streak.join(", ")}.` : "Jeszcze nie ma czystych miesięcy z rzędu.",
      ...(diffs.length ? [`RÓŻNICA w: ${diffs.join(", ")}.`] : []), "Aplikacja sprawdza to sama każdego dnia."],
      ...(ok(1) ? {} : { guide: monthsGuide() }) },
    { ...(f.pit36 ?? { lines: ["Brak ksiąg roku albo rok nie jest na skali."] }), title: `PIT-36 za ${f.firstYear} wysłany`, state: st(ok(2)), due,
      ...(c.pit36 ? { lines: [`Wysłany ${plDate(c.pit36)}.`], action: undefined, guide: undefined, links: undefined } : {}) },
    { title: "Cały miesiąc na obu serwerach testowych", state: st(ok(3)),
      lines: ok(3) ? ["Ostatni miesiąc przeszedł na testowym KSeF i bramce JPK."] : ["Uruchom na komputerze test miesiąca: wysyła zmyślone dane na serwery testowe."],
      ...(ok(3) ? {} : { copies: [{ label: "Polecenie", value: "bun tools/test-month/src/cli.ts run" }], guide: { label: "Krok po kroku", pages: [
        { title: "Na komputerze", lines: ["Skopiuj polecenie i uruchom je w terminalu w folderze projektu.",
          "Bierze świeżą kopię z biura, wysyła faktury miesiąca na testowy KSeF, a JPK na testową bramkę MF.", "Na końcu pisze ALL OK."],
          copies: [{ label: "Polecenie", value: "bun tools/test-month/src/cli.ts run" }], mock: term("bun tools/test-month/src/cli.ts run", "ALL OK") },
        { title: "Gdy coś nie przejdzie", lines: ["Polecenie mówi, który test padł. Pliki są w ~/.local/share/ksiegowosc/test-month/<miesiąc>/.",
          "Popraw przyczynę i uruchom je jeszcze raz. Ten krok odhaczy się sam."] }] } }) },
    { title: "Test odtworzenia kopii w ostatnich 40 dniach", state: st(ok(4)),
      lines: ok(4) ? ["Ostatnia kopia dała się odtworzyć bez utraty pliku."] : ["Test idzie sam 1. dnia miesiąca o 3:30. Gdy go brak albo jest za stary, uruchom go na komputerze."],
      ...(ok(4) ? {} : { copies: [{ label: "Polecenie", value: "ksiegowosc backup restore-test" }], guide: { label: "Krok po kroku", pages: [
        { title: "Na komputerze", lines: ["Skopiuj polecenie i uruchom je w terminalu.", "Czyta ostatnią paczkę kluczem i porównuje każdy plik z żywym."],
          copies: [{ label: "Polecenie", value: "ksiegowosc backup restore-test" }], mock: term("ksiegowosc backup restore-test", "0 brakujących plików") },
        { title: "Gdy brakuje pliku", lines: ["Test mówi, których plików brak. Zrób nową kopię (ksiegowosc backup) i powtórz test.",
          "Gdy kopia w ogóle nie powstaje, zajrzyj do docs/backup.md."] }] } }) },
    { title: "Konto firmy zostaje po odejściu z biura", state: st(ok(5)),
      lines: ok(5) ? ["Faktury podają konto w innym banku niż biuro."] : ["Faktury podają jeszcze konto biura (UniCredit): działa tylko w płatnym planie biura.",
        "Przenosiny konta mają własną listę kroków, z instrukcją krok po kroku."],
      open: { label: "Zmiana konta firmowego", path: "/api/bank-switch", title: "Zmiana konta firmowego" } },
    { title: "Wypowiedzenie umowy z biurem", state: st(!!c.cancelled), ...(c.cancelled || !noticeFrom ? {} : { from: noticeFrom }),
      lines: last ? [`Złożone ${plDate(c.cancelled!)}. Biuro księguje jeszcze ${monthName(last)}; dostęp do biura masz do ${plDate(lastDay(addMonths(last, 1)))}.`]
        : [gateOk ? "Punkty 1–5 są gotowe: możesz wypowiedzieć umowę." : "Najpierw punkty 1–5. Instrukcja mówi już, jak i kiedy.",
          "Wypowiedzenie trwa miesiąc; miesiąc, w którym je złożysz, biuro księguje jako ostatni."],
      ...(c.cancelled ? {} : { guide: cancelGuide(f), links: [{ label: "Otwórz biuro", url: PROVIDER_APP }],
        ...(gateOk ? { action: { label: "Złożyłem wypowiedzenie", path: "/api/leave-provider/cancelled" } } : {}) }) },
    { title: "Po odejściu: pełnomocnictwa, KSeF, konto biura", state: st(!!c.cleaned), ...(c.cleaned || !cleanFrom ? {} : { from: cleanFrom }),
      lines: c.cleaned ? [`Zrobione ${plDate(c.cleaned)}.`] : [
        last ? `Po ${plDate(lastDay(addMonths(last, 1)))}, gdy księgowa złoży deklaracje za ${monthName(last)}:` : "Po końcu umowy z biurem:",
        `odwołaj UPL-1 (urząd skarbowy)${f.draByAccountant ? ", ZUS-PEL (ZUS)" : ""}, unieważnij certyfikat biura w KSeF, zamknij konto UniCredit i konto w biurze.`],
      ...(c.cleaned ? {} : { guide: cleanupGuide(f), ...(c.cancelled ? { action: { label: "Wszystko zrobione", path: "/api/leave-provider/cleaned" } } : {}) }) },
  ];
  const n = steps.filter((s) => s.state === "done").length;
  return {
    title: "Odejście od biura",
    intro: c.cleaned ? "Gotowe: firma działa bez biura." : `Zrobione ${n} z ${steps.length}. ${gateOk ? "Można odejść od biura." : "Jeszcze zostajemy z biurem."}`
      + " Punkty 1–5 aplikacja sprawdza sama.",
    steps, warnings: [], source: "kopia z biura, testy miesiąca i kopii, gate.json, pomoc i warunki biura (12.12.2026)",
  };
}

export function leaveRoute(app: Hono, d: LeaveDeps | undefined): void {
  if (!d) return;
  const confirms = (): Confirms => (existsSync(d.confirms) ? JSON.parse(readFileSync(d.confirms, "utf8")) : {});
  app.get("/api/leave-provider", async (c) => {
    c.header("Cache-Control", "no-store");
    try {
      return c.json(leaveOf({ ...(await d.facts()), confirms: confirms(), today: d.today() }));
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
  const SAID = { pit36: "Zapisane: PIT-36 wysłany.", cancelled: "Zapisane: wypowiedzenie złożone.", cleaned: "Zapisane: wszystko po odejściu od biura zrobione." };
  app.post("/api/leave-provider/:what", (c) => {
    const what = c.req.param("what") as keyof typeof SAID;
    if (!Object.hasOwn(SAID, what)) return c.json({ error: "Nie ma takiego kroku." }, 404);
    writeFileSync(d.confirms, JSON.stringify({ ...confirms(), [what]: d.today() }, null, 2), { mode: 0o600 });
    return c.json({ said: SAID[what] });
  });
}
