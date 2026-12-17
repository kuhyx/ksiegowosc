# How we send a JPK to the MF gate

We checked these rules on 2026-12-07.
The MF spec `Specyfikacja interfejsów usług JPK` (version `5.2.0`) gives them.
We keep a copy in `data/sources/` (out of git).

## The code calls the test gate only

- The test gate has the host `test-e-dokumenty.mf.gov.pl`.
- A test checks the host before each call.
- No source file holds the live host.
- A test checks each source file for it.
- The tool never sends a real file: the provider sends the JPK of the books.
- The tool just does a dry run of that send (`docs/jpk-year.md`).
- We sign test sends with fake data.
- We never put your own data on the test gate.
- The test gate reads just the end of the `NIP` in `AuthData`.
- It takes a `NIP` that ends in `0`, `2`, `4`, `6` or `8`.
- It gives code `419` to the rest.
- So our fake firm has the `NIP` `2222222222`.
- On `2026-12-07` the test gate took our fake JPK and gave a `UPO`.

## We pack the JPK in four steps

- We write the JPK as `UTF-8` XML.
- We pack it in one ZIP file with `DEFLATE`.
- We lock the ZIP with `AES-256` in `CBC` mode, with `PKCS#7` pad.
- Each send gets a new key and a new `IV`.
- The `IV` takes `16 bytes`.
- We lock that key with the MF test key, by `RSA` with `PKCS#1` pad.
- We can use the MF test key up to `2027-07-07`.

## The `InitUpload` file tells the gate what comes

- It names the kind `JPK` and the version `01.02.01.20160617`.
- It holds the locked key, in `Base64`.
- It gives the form code `JPK_V7M (3)` and its version `1-0E`.
- It gives the size of the JPK and its `SHA-256` sum.
- It gives the `IV`, and the size and `MD5` sum of the locked ZIP.

## We prove who sends it with `AuthData`

- The `AuthData` holds the `NIP` and the first and last name.
- It holds the birth date too.
- It also holds the `przychód` from the `PIT` of two years back.
- So a JPK from `2027` needs the `przychód` of `2025`.
- We lock `AuthData` with the same key and the same `IV`.
- The `SIG-2008_v2-0.xsd` sets its form.
- A firm may use a `XAdES` seal in its place.
- The gate takes just one of the two.

## The gate takes the file in four calls

- `InitUploadSigned` gets the `InitUpload` and gives back a code and a link.
- We put the locked ZIP to that link, with the heads it gives.
- `FinishUpload` ends the send.
- `Status` gives the state of the send.
- Once the gate checks the file, `Status` gives the `UPO` too.
- Code `200` brings the `UPO`.
- Codes from `401` to `433` show a fault.
- We keep each `UPO`, since it proves we sent the JPK.
- The `UPO` must name our code and our `SHA-256` sum.
- The `UPO` must also hold `Przyjeto` set to `true`.
- Else the code stops the send with a fault.
