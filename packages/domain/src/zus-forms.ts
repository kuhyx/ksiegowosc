// What to put on the ZUS forms when the scheme changes (docs/legal/zus-zdrowotna.md). Sources in data/sources/:
// ZUS guides "ZUS ZWUA" and "ZUS ZUA" (May 2022), "Ogólne zasady" (Aug 2023: code lists), and the 2026 guide
// for firms (przykład 94: ZWUA with the old code 05 40, ZUA with 05 70, both within 7 days).
import { type IsoDate, type Period, addDays, deadline } from "./dates";
import type { ZusScheme } from "./zus";

/** Title code: 4 digits for the scheme, then 0 = no pension or disability pension, 0 = no disability ruling. */
export const TITLE_CODE: Record<ZusScheme, string> = {
  ulgaNaStart: "05 40 0 0",
  preferential: "05 70 0 0",
  full: "05 10 0 0",
};

export interface FormField { block: string; field: string; value: string }
export interface ZusForm { form: "ZWUA" | "ZUA"; what: string; fields: FormField[] }

export interface SchemeForms { period: Period; startDay: IsoDate; by: IsoDate; forms: ZusForm[]; notes: string[] }

/**
 * The ZWUA and ZUA for a change of scheme on the first day of `period`. Both carry the same day, so there is no
 * gap in cover. NFZ branch: o.nfz; 01R (Dolnośląski) when the settings give none.
 */
export function schemeForms(period: Period, prev: ZusScheme, now: ZusScheme, o: { sickness: boolean; nfz?: string }): SchemeForms {
  const day = `${period}-01`;
  const x = "X";
  const zwua: ZusForm = {
    form: "ZWUA", what: `end title ${TITLE_CODE[prev]}`,
    fields: [
      { block: "I", field: "01", value: `${x} (wyrejestrowanie)` },
      { block: "IV", field: "01 kod tytułu ubezpieczenia", value: TITLE_CODE[prev] },
      { block: "IV", field: "02 data wyrejestrowania", value: day },
      { block: "IV", field: "03 kod przyczyny wyrejestrowania", value: "600 (inna przyczyna wyrejestrowania)" },
      { block: "V", field: "-", value: "leave empty (only for a job that ended, cause 100 or 500)" },
    ],
  };
  const zua: ZusForm = {
    form: "ZUA", what: `start title ${TITLE_CODE[now]}`,
    fields: [
      { block: "I", field: "01", value: `${x} (zgłoszenie do ubezpieczeń)` },
      { block: "V", field: "01 kod tytułu ubezpieczenia", value: TITLE_CODE[now] },
      { block: "VI", field: "01 data powstania obowiązku", value: day },
      { block: "VI", field: "02 emerytalne", value: x },
      { block: "VI", field: "03 rentowe", value: x },
      { block: "VI", field: "04 chorobowe", value: "empty (for a firm it is not compulsory)" },
      { block: "VI", field: "05 wypadkowe", value: x },
      { block: "VII", field: "01 data (zdrowotne)", value: day },
      { block: "VII", field: "02 oddział NFZ", value: o.nfz ?? "01R" },
      ...(o.sickness
        ? [{ block: "VIII", field: "05 chorobowe", value: x }, { block: "VIII", field: "06 data", value: day }]
        : [{ block: "VIII", field: "-", value: "leave empty (no sickness cover)" }]),
    ],
  };
  return {
    period, startDay: day, by: deadline(addDays(day, 7)), forms: [zwua, zua],
    notes: [
      "Send the ZWUA first, then the ZUA, both in eZUS (PUE). Blocks II, III, IV and the address come from your data.",
      "Sickness cover starts on the day asked only if the ZUA goes in within 7 days.",
      "Then send the DRA for the month by day 20 of the next month, at the new rates.",
    ],
  };
}
