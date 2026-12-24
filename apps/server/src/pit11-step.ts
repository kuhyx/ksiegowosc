// The year-end step "PIT-11 za YYYY" (another payer's PIT-11, from tax.json pit11From) and POST /api/year-end/pit11.
// On the phone its key opens e-Urząd Skarbowy inside the app (StepAction.browse): each file you download there goes to
// Dokumenty firmy > Z telefonu, then the app POSTs here; this reads each new PIT-11 into tax.json (pit11-sync.ts)
// and says what it found. MF's guide says Twój e-PIT shows the payers' documents, maybe with no download: then the
// payer's own copy (post or e-mail) is the way, sent from the phone.
import { basename } from "node:path";
import type { Hono } from "hono";
import { addDays, deadline } from "@ksiegowosc/domain";
import type { Settings } from "@ksiegowosc/provider-export/snapshot";
import type { Step } from "./steps";

/* eslint-disable @typescript-eslint/no-explicit-any */

export const EUS = "https://www.podatki.gov.pl/e-urzad-skarbowy/";

const read = (j: any) => `${j.payer}: przychód ${j.pay} zł, zaliczka ${j.advance} zł${j.file ? ` (${basename(String(j.file))})` : ""}`;

export function pit11Step(settings: Settings, year: number): Step | null {
  const from = settings.pit11From?.[year];
  if (!from) return null;
  const jobs: any[] = settings.jobs?.[year] ?? [];
  const due = deadline(addDays(`${year + 1}-03-01`, -1));
  if (jobs.length) return { title: `PIT-11 za ${year}`, state: "done", lines: jobs.map((j) => `Wczytany: ${read(j)}. PIT-36 (podgląd) już go liczy.`) };
  return {
    title: `PIT-11 za ${year}`, state: "todo", from: `${year + 1}-02-15`, due, links: [{ label: "Otwórz e-Urząd Skarbowy", url: EUS }],
    lines: [`Od: ${from}. Przychodzi do końca lutego (poczta lub e-mail); w e-Urzędzie Skarbowym jest od ok. 15 lutego.`,
      "Na telefonie: „Pobierz z e-Urzędu” otwiera go w aplikacji. Zaloguj się, wejdź w Twój e-PIT > Dokumenty i otwórz PIT-11.",
      "Gdy e-Urząd da przycisk pobierania (PDF albo XML), aplikacja weźmie plik sama i go wczyta.",
      "Gdy da tylko podgląd: wyślij PIT-11 od płatnika z telefonu (Dokumenty firmy > Wyślij plik) albo zapisz go w Pobranych na komputerze."],
    action: { label: "Pobierz z e-Urzędu", path: "/api/year-end/pit11", browse: { url: EUS, prefix: "PIT-11" } },
  };
}

export interface Pit11RouteDeps {
  settings: () => Promise<Settings>;
  year: () => number;
  /** Reads each new PIT-11 (Downloads, the phone's folder) into tax.json (pit11-sync.ts). */
  pit11?: () => void;
}

/** POST /api/year-end/pit11: reads the new files, then says which PIT-11 of the year tax.json holds. */
export function pit11Route(app: Hono, x: Pit11RouteDeps): void {
  app.post("/api/year-end/pit11", async (c) => {
    x.pit11?.();
    const year = x.year(), jobs: any[] = (await x.settings()).jobs?.[year] ?? [];
    return c.json({ said: jobs.length ? `PIT-11 za ${year} wczytany: ${jobs.map(read).join("; ")}.`
      : `Nie ma jeszcze PIT-11 za ${year}: ani w Pobranych, ani z telefonu.` });
  });
}
