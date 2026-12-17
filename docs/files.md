# Which the provider files we can make

We keep the files from the provider in `~/.local/share/ksiegowosc/provider-manual/`.
This page sets each kind next to what we make.

## We make our own forms

- `tools/invoice` makes each invoice as `FA(3)` and as a `PDF` with its `QR` code.
- It sends the file to the `KSeF` test host and keeps the `UPO` (`docs/invoices.md`).
- `jpk-gate` makes the `JPK` and sends it to the `MF` test gate.
- It keeps the `UPO` of the `MF` as an `XML` file.
- `dra` makes the ZUS `DRA` as a file for eZUS (`docs/dra-kedu.md`).
- We make the book of the month (`KPiR`) too.

## The other side makes each proof

- A proof shows that ZUS, the `MF` or a bank got your form.
- A bank's proof shows that it sent your cash.
- Each one signs its own proof, so no tool of ours can make one.
- We would fake a proof if we drew it up.
- We get each proof when we send the form or pay.

## Each file has its own source

- In `UPO/*.ewd`, ZUS shows that it got a `DRA`.
- ZUS signs it, and it holds an `XML` file.
- The provider sends the `DRA` now, so ZUS sends this proof to the provider.
- eZUS has no `API`, so you will send our `DRA` in eZUS.
- Then eZUS gives you this proof.
- In `Urzędowe/upo-N.pdf`, the `MF` shows that it got a `JPK`.
- `jpk-gate` gets the same `UPO`, but just as `XML`.
- The law counts the `XML`; the `PDF` just shows it.
- `jpk-gate upo-pdf <upo.xml>` prints it as a `PDF`, as the `MF` does.
- The app shows each `UPO` as `XML` and as `PDF`, from `KSeF` too.
- `Potwierdzenia przelewów` holds the proof of each transfer.
- The bank or `Autopay` makes it.
- The provider pays some tax and its own fee through `Autopay`.
- You get this proof from your bank, in the bank app.
- The bank link gives us the lines, but not the bank's `PDF`.
- `Załączniki z CEiDG` holds the form that set up the firm.
- `CEiDG` made it once, and no tool needs to make it again.
- In `zus-dra-YYYY-MM-filed.pdf`, eZUS shows the `DRA` that the provider sent.
- `month` reads its sum and checks it with our `DRA`.
- `dra` prints our `DRA` as a `PDF` too, next to its file.
- The `PDF` shows each part of the form and its sums.
- It is our print, so it proves nothing: eZUS gives the proof.
- The `zip` holds the files above, as the provider sends them.
