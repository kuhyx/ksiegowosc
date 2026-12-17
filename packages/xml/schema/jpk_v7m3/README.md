# These sums check each `JPK_V7M(3)` schema file

The MF wrote four schema files for the JPK of each month.
You find the main file at `https://crd.gov.pl/wzor/2025/12/19/14090/schemat.xsd`.
That file loads three more files from `http://crd.gov.pl/xml/schematy/dziedzinowe/mf/`.
We got all four on `2026-12-07`.
We send this form for each month from `2026-02` on.

The files are too big for git, so `src/xsd.ts` gets them on first use.
It keeps them in `~/.cache/ksiegowosc/xsd/jpk_v7m3`.
`SHA256SUMS` lists a check sum for each file from the MF.
A wrong sum makes the code stop.
Then the MF has changed the schema, and we must read the change.
