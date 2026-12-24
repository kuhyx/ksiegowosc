# This folder holds a test file from the MF

The MF gives a UPO for each invoice, and this file shows one.
We saved it as `upo-faktura-kontekst-id-nip.xml`.
The MF wrote it for the KSeF docs, as a model.
We took it from `https://github.com/CIRFMF/ksef-docs`, commit `5e35900`.
The repo keeps it in `faktury/upo/przyklady/v4-3/kontekst-nip/`.
The MF lets us copy the docs, by the `MIT` terms in `LICENSE.txt`.
Our tests read this file to check the code that reads a UPO.
