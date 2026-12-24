# This note sets the law for our invoices and KSeF

We checked this law on 2026-12-03.
The MF brochure on `FA(3)` from `2026-03-04` gives the main rules.
We keep a copy in `data/sources/` (out of git).

## Each invoice to a client out of the EU sets these flags

- The rate field `P_12` gets `np I`.
- That code says that we sell the work out of Poland (`art. 28b`).
- We put the sum in `P_13_8`, and in `P_15` too.
- Each invoice must bear the note `odwrotne obciążenie` (`art. 106e ust. 1 pkt 18`).
- A KIS ruling (`2024-08-01`) wants it for a buyer out of the EU.
- The brochure sets the flag `P_18` to `1` when the invoice bears that note.
- It sets `P_18` to `2` in each other case.

## The flag must fit the note

- An invoice with the note `odwrotne obciążenie` needs `P_18 = 1`.
- With `P_18 = 2`, it breaks the rule of its own note.
- That does not change the tax, a sum or a rate.
- Our code sets `P_18` to `1` on each such invoice.
- The shadow check warns of an invoice where the two do not fit.

## A small firm can skip KSeF till the end of 2026

- Till `2026-12-31`, `art. 145m` lets a firm skip the KSeF step.
- The firm keeps that right while it sells `10,000 zł` gross a month or less.
- Example: a firm starts on `2026-02-02` and sells `10,000 zł` a month.
- It sends one invoice a month to Example Client Ltd.
- So `1/03/2026`, for work done in February, could skip the KSeF step.
- A second sale of `10,000 zł` in one month would have to go through KSeF.
- From `2027-01-01`, KSeF must get each invoice that we send.

## The books put each sale in the right month

- Case: the sale of `1/03/2026` took place on `2026-02-28`.
- So February holds the tax point (`art. 19a ust. 1`).
- The KPiR of February shows `10,000 zł`, and that is right.
