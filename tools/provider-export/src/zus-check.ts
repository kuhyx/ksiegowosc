// Did the ZWUA and ZUA go out? eZUS has no public API, so we can not ask ZUS. We check it the indirect way:
// once the form deadline has passed, the provider's own ZUS for the new scheme's first month must show the new
// social part, and its account must no longer say "Ulga na start" (zus-zdrowotna.md). You still glance at eZUS once.
import { type IsoDate, formatPln, periodOf, schemeChanges, socialZus, zusScheme } from "@ksiegowosc/domain";
import type { Settings } from "./snapshot";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface ZusCheck { ok: boolean; text: string }

export function zusFormsCheck(account: any, fees: any[], s: Pick<Settings, "firmStart" | "sickness">, today: IsoDate): ZusCheck[] {
  const out: ZusCheck[] = [];
  const past = schemeChanges(s.firmStart, periodOf(s.firmStart), periodOf(today)).filter((o) => o.date < today);
  for (const o of past) {
    const p = o.period!, scheme = zusScheme(p, s.firmStart), want = socialZus(p, scheme, s.sickness).social;
    const fee = fees.find((f) => String(f.period).startsWith(p));
    if (!fee) out.push({ ok: false, text: `The provider has no ZUS for ${p} in this snapshot: run \`export\`, then check eZUS` });
    else if (fee.social_amount_price !== want)
      out.push({ ok: false, text: `The provider counts social ZUS ${formatPln(fee.social_amount_price)} zł for ${p}, we count ` +
        `${formatPln(want)} zł (${scheme}): the ZWUA/ZUA may not have gone out; check eZUS` });
    else out.push({ ok: true, text: `The provider's social ZUS for ${p} is ${formatPln(want)} zł, as the ${scheme} scheme wants` });
  }
  const last = past.at(-1);
  if (last && zusScheme(last.period!, s.firmStart) !== "ulgaNaStart" && account?.accounting_settings?.zus?.value === "zus_launch_relief")
    out.push({ ok: false, text: `The provider still has the ZUS scheme "Ulga na start" after ${last.date}: check eZUS and tell the provider` });
  return out;
}
