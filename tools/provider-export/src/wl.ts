// MF Biała lista (white list of VAT payers): read-only GET to wl-api.mf.gov.pl, no key needed.
// Why: a cost over 15,000 zł paid to an account not on the list is not a tax cost (art. 22p PIT)
// and costs joint VAT liability (art. 117ba OP), unless reported (ZAW-NR) within 7 days.
// API: GET /api/check/nip/{nip}/bank-account/{nrb}?date=YYYY-MM-DD → { result: { accountAssigned: "TAK"|"NIE", requestId } }.
import type { IsoDate } from "@ksiegowosc/domain";

export const WL_HOST = "wl-api.mf.gov.pl";
type Fetch = (url: string, init?: { method?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

export interface WlCheck { nip: string; account: string; date: IsoDate; onList: boolean; requestId: string }

/** Only GET, only to WL_HOST: a test asserts the URL. */
export function wlUrl(nip: string, account: string, date: IsoDate): string {
  const n = nip.replace(/\D/g, ""), a = account.replace(/\s|^PL/gi, "");
  if (!/^\d{10}$/.test(n)) throw new Error("NIP must have 10 digits");
  if (!/^\d{26}$/.test(a)) throw new Error("account must have 26 digits (NRB)");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("date must be YYYY-MM-DD");
  return `https://${WL_HOST}/api/check/nip/${n}/bank-account/${a}?date=${date}`;
}

export async function wlCheck(nip: string, account: string, date: IsoDate, f: Fetch = fetch): Promise<WlCheck> {
  const url = wlUrl(nip, account, date);
  if (new URL(url).host !== WL_HOST) throw new Error("host lock");
  const r = await f(url, { method: "GET" });
  if (r.status !== 200) throw new Error(`Biała lista: HTTP ${r.status}`);
  const j = (await r.json()) as { result?: { accountAssigned?: string; requestId?: string } };
  const v = j.result?.accountAssigned;
  if (v !== "TAK" && v !== "NIE") throw new Error("Biała lista: no accountAssigned in the answer");
  return { nip: nip.replace(/\D/g, ""), account: account.replace(/\s|^PL/gi, ""), date, onList: v === "TAK", requestId: j.result?.requestId ?? "" };
}

/** Art. 22p PIT: the check matters for one payment over 15,000 zł (gross) to a VAT payer, by transfer. */
export const WL_LIMIT_GR = 1_500_000;

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Costs that need the check: gross over 15,000 zł. `account` is missing when the provider holds none. */
export function wlCandidates(costs: any[]): { number: string; date: IsoDate; nip: string; account?: string; gross: number }[] {
  return costs.filter((c) => (c.gross_price ?? 0) > WL_LIMIT_GR).map((c) => ({
    number: c.number, date: c.issue_date, nip: String(c.seller_tax_code ?? ""), account: c.seller_bank_account ?? undefined, gross: c.gross_price,
  }));
}

/** Our own firm on the list on [date]: GET /api/search/nip/{nip}. A firm not registered for VAT (exempt, art. 113)
 *  is not there, which is normal; a listed one says "Czynny" or "Zwolniony". */
export interface WlFirm { listed: boolean; statusVat: string | null; requestId: string }

export async function wlFirm(nip: string, date: IsoDate, f: Fetch = fetch): Promise<WlFirm> {
  const n = nip.replace(/\D/g, "");
  if (!/^\d{10}$/.test(n)) throw new Error("NIP must have 10 digits");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("date must be YYYY-MM-DD");
  const r = await f(`https://${WL_HOST}/api/search/nip/${n}?date=${date}`, { method: "GET" });
  if (r.status !== 200) throw new Error(`Biała lista: HTTP ${r.status}`);
  const j = (await r.json()) as { result?: { subject?: { statusVat?: string } | null; requestId?: string } };
  const s = j.result?.subject;
  return { listed: !!s, statusVat: s?.statusVat ?? null, requestId: j.result?.requestId ?? "" };
}
