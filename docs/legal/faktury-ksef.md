# This note sets the law for our invoices and KSeF

We checked this law on 2026-12-07.
The MF brochure on `FA(3)` from `2026-03-04` gives the main rules.
We keep a copy in `data/sources/` (out of git).

## Each invoice to our US client sets these flags

- The rate field `P_12` gets `np I`.
- That code says that we sell the work out of Poland (`art. 28b`).
- We put the sum in `P_13_8`, and in `P_15` too.
- Each invoice must bear the note `odwrotne obciążenie` (`art. 106e ust. 1 pkt 18`).
- A KIS ruling (`2024-08-01`) wants it for a buyer out of the EU.
- The brochure sets the flag `P_18` to `1` when the invoice bears that note.
- It sets `P_18` to `2` in each other case.

## The shadow check found a flaw in four provider invoices

- The invoices of July to October set `P_18` to `2`.
- All six invoices bear the note `odwrotne obciążenie`.
- The November invoice sets `P_18` to `1`, and that one is right.
- So four invoices break the rule of their own note.
- The flaw does not change the tax.
- Each sum and each rate keeps its value.
- Our next step: we ask the provider if they will fix those four invoices.
- Our code will set `P_18` to `1` on each such invoice.

## The June invoice could skip KSeF

- Invoice `1/07/2026` bears the date `2026-07-03`, for work done in June.
- KSeF got it on `2026-07-28`.
- Till `2026-12-31`, `art. 145m` lets a firm skip the KSeF step.
- The firm keeps that right while it sells `10,000 zł` gross a month or less.
- In June we made one sale of `10,000 zł`.
- So that invoice could skip the KSeF step.
- July had two sales, `20,000 zł` in all.
- So the July invoice `2/07/2026` had to go through KSeF, and it did.
- From `2027-01-01`, KSeF must get each invoice that we send.

## The books put each sale in the right month

- The sale of `1/07/2026` took place on `2026-06-30`.
- So June holds the tax point (`art. 19a ust. 1`).
- The KPiR of June shows `10,000 zł`, and that is right.
