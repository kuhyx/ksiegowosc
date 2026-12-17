# These files let us send a JPK to the MF gate

We got the first three files on `2026-12-07`.

- `mf-test-key.pem` holds the MF key for the test gate.
- We took it from a ZIP at `https://podatki.gov.pl/media/4qxjgyvn/test_e_dokumenty_mf_gov_pl_certum_2025.zip`.
- We can use it up to `2027-07-07`.
- `mf-live-key.pem` holds the MF key for the live gate.
- We got it on `2026-12-09`.
- We took it from a ZIP at `https://podatki.gov.pl/media/tqid0waq/jpk_e_dokumenty_mf_gov_pl_certum_2025.zip`.
- It also works up to `2027-07-07`, so it covers the April 2027 send.
- A test checks the key for the names `jpk@mf.gov.pl` and `Certum`.
- `SIG-2008_v2-0.xsd` sets the form of `AuthData`.
- We took it from `https://www.podatki.gov.pl/media/10553/sig-2008_v2-0.xsd`.
- `initupload-sample.xml` shows a real `InitUpload` file from the MF.
- Our tests check that our `InitUpload` keeps the same shape.

`SHA256SUMS` lists a check sum for each file.
A wrong sum makes the test fail.
