# How we send an invoice to the KSeF test host

We checked these rules on 2026-12-07.
The MF docs for `KSeF 2.0` give them: `https://github.com/CIRFMF/ksef-docs`, commit `5e35900`.
We read `srodowiska.md`, `uwierzytelnianie.md` and `sesja-interaktywna.md` there.
We read `auth/podpis-xades.md` and `auth/testowe-certyfikaty-i-podpisy-xades.md` too.
We took each call and field from `open-api.json`.

## The code calls the test host and no other host

- KSeF runs three hosts: the test host, the `demo` host and the live host.
- The `demo` host has the same set-up as the live host.
- Firms use it for a last check of their code.
- It wants a real cert, so we keep off it too.
- Our code calls just the test host, `api-test.ksef.mf.gov.pl`.
- The lock in `packages/xml/src/ksef-gate.ts` checks each link before each call.
- It wants `https`, no port, and the whole host name, with no change.
- It turns down the `demo` host and the live host.
- A test scans all our code for KSeF host names.
- Any other host name makes the test fail.
- It lets one more name pass: `http://ksef.mf.gov.pl/auth/token/2.0`.
- That name tags the form we sign to log in.
- It names a form, and we never call it.
- The MF lets each firm share the test host with all other firms.
- So the docs tell us to use a made-up `NIP` there.
- Each send makes a new `NIP` by chance.
- That `NIP` has a right check digit.
- We made up the buyer, the bank and the sums too.
- We send no data from your books to the test host.

## We make a cert, and we log in with it

- The test host takes a cert that we sign on our own.
- The `demo` host and the live host do not take it.
- Our cert names a made-up man, with `serialNumber` set to `TINPL-<NIP>`.
- We sign the `AuthTokenRequest` with it, by `XAdES-BES`.
- The `AuthTokenRequest` holds the `challenge` from the host and our `NIP`.
- We use `RSA` with `SHA-256`, and `exc-c14n` form.
- A test checks our seal with `xmlsec1`.
- The host gives back a short code, and we ask for the state.
- Code `200` means we logged in.
- Then we swap the code for an `accessToken`.

## We send one invoice in one session

- We get the MF keys from `security/public-key-certificates`.
- We pick the key for `SymmetricKeyEncryption`.
- We lock the invoice with `AES-256` in `CBC` mode, with `PKCS#7` pad.
- Each session gets a new key and a new `IV`.
- We lock that key with the MF key, by `RSA-OAEP` with `SHA-256`.
- We start a session for the form `FA (3)`, version `1-0E`.
- We send the locked invoice with its `SHA-256` sum and its size.
- We check its state till we get code `200` or a fault.
- Then we close the session.
- The host gives a `UPO` for the invoice and one for the session.

## We check the `UPO`

- It must name the test host: `środowisko testowe (TE)`.
- It must name our session, our `NIP` and the code of our invoice.
- It must hold the `SHA-256` sum of our invoice.
- It must give the invoice a KSeF code that starts with our `NIP`.
- The MF seals each `UPO`, and `xmlsec1` checks that seal.
- We keep each file in `~/.local/share/ksiegowosc/ksef-test/`, in a mode 700 folder.

## The first live send got a `UPO`

- On `2026-12-07` at `21:33` we sent one fake invoice.
- The host gave it a KSeF code and a `UPO`.
- The `UPO` held our sum, and its seal checked out.
- The MF shuts the test host from `16:00` to `18:00` each day, for work.
