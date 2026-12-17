# These sums check each `FA(3)` schema file

The MF wrote four schema files for each KSeF invoice.
You find the main file at `https://crd.gov.pl/wzor/2025/06/25/13775/schemat.xsd`.
That file loads three more files from `http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/01/05/eD/DefinicjeTypy/`.
We got all four on `2026-12-07`.

The files are too big for git, so `src/xsd.ts` gets them on first use.
It keeps them in `~/.cache/ksiegowosc/xsd/fa3`.
`SHA256SUMS` lists a check sum for each file from the MF.
A wrong sum makes the code stop.
Then the MF has changed the schema, and we must read the change.

The code makes one change to its own copy.
Each `schemaLocation` now names the local file, not a web link.
So the test can check our XML with no net.
