// What the server's step lists offer and a browser cannot do: keys that mail, sign, print or ask an office, photos of
// public pages, and lines that promise the app will do one of these.
/* eslint-disable @typescript-eslint/no-explicit-any */

/** Lines that replace a step's own, by the start of its title. */
const LINES: [string, (own: string[]) => string[]][] = [
  ["Spis", (l) => [l[0]!, "Na tej stronie PDF spisu nie powstaje."]],
  ["e-Doręczenia", (l) => l.filter((x) => x.startsWith("Każda firma"))],
  ["JPK:", () => ["Plik JPK robi biuro i przysyła e-mailem."]],
  ["UPO", () => ["PDF z UPO wyślij do biura zwykłym e-mailem."]],
  ["PIT-36", (l) => l.filter((x) => !x.startsWith("Wtedy aplikacja"))],
];

/** Words in any line or guide page that promise what only the PC does, or point at a removed photo. */
const WORDS: [string, string][] = [
  [" (w czerwonej ramce)", ""],
  [" (robi to e-mail do biura z tej listy)", ""],
  [" Od 1 stycznia przypomni Ci o tym notatka dnia.", ""],
  ["Aplikacja przejdzie na ryczałt sama, gdy biuro pokaże nową formę.", "Tutaj formę zmienisz w „Dane”."],
  ["a kopia z biura ją pokaże", "a tutaj dodaj ją w „Dane”"],
];
const say = (lines: string[] = []) => lines.map((l) => WORDS.reduce((t, [a, b]) => t.replace(a, b), l));

export function cutSteps(list: { steps?: any[] }): void {
  if (!list.steps) return;
  // The mail to the accountant is all that step is.
  list.steps = list.steps.filter((s) => s.action?.path !== "/api/year-end/accountant");
  for (const s of list.steps) {
    delete s.action;
    // A JPK step that holds the file keeps its own lines: they say where the file came from.
    for (const [start, lines] of LINES) if (s.title.startsWith(start) && !(start === "JPK:" && s.file)) s.lines = lines(s.lines);
    if (s.lines) s.lines = say(s.lines);
    // The office's own page is a placeholder address in this repo.
    if (s.links) s.links = s.links.filter((l: any) => !l.url.includes("provider.example"));
    for (const page of s.guide?.pages ?? []) {
      delete page.shot;
      if (page.lines) page.lines = say(page.lines);
    }
  }
}

/** "Moja firma" and the PIT-36 preview: the same page shape (sections of rows, warnings, source). */
export function cutFirm(page: { sections: any[]; source: string }): void {
  page.sections = page.sections.filter((s) => s.title !== "KSeF");
  for (const s of page.sections) s.rows = s.rows.filter((r: any) => r.label !== "PESEL");
  page.source = "🔒 Lokalnie";
}
