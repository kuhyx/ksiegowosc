# The test app has fake books

- The test app runs the real code on fake books.
- It calls a test server on this PC.
- It never calls the real server.
- With it, Claude can try each screen first.
- Claude then puts the new real build on the phone.
- Only Claude tries the test app.
- Your phone never gets it.

## How you run it

```sh
./demo.sh          # it builds the test app, puts it on a fake phone, runs the server
./demo.sh server   # it runs just the test server (see http://localhost:8788 on this PC)
```

- `Ctrl-C` stops the test server.
- `demo.sh` puts the test app only on a fake phone (`emulator-*` in `adb`).
- If `adb` sees only your phone, it puts nothing on it.
- Then it just says where the file is.
- The phone shows its name as `DEBUG ONLY`.
- Its red sign shows `DEBUG ONLY` and `NIE UŻYWAĆ`.
- Each screen has a red band with the word `DEBUG` at the top.
- The sign-in screen says not to use it.
- It has its own package: `com.kuhy.ksiegowosc_app.demo`.
- So it shares no data with the real app.
- With `adb reverse`, the fake phone finds the test server at `localhost:8788`.
- To sign in, you tap `Zaloguj do wersji demo`.
- The test app needs no passkey.

## The test server keeps off the real data

- `apps/server/src/demo.ts` makes a new folder in `/tmp` each time it starts.
- It then runs the same code once more, with that folder as `HOME`.
- So the code reads each file from that folder.
- The code reads none of your real files.
- `demo-data.ts` fills the folder with fake books.
- They have the same shape as the real files from the provider.
- If the folder holds books, the code stops and writes no file.
- The test server turns off `fetch`, so it can not reach the net.
- The tax agent gives a fixed text and asks no one.
- Just the test server has the path `POST /api/auth/demo`.
- The real server does not have it.
- When the test server stops, it wipes its folder.

## The fake books have these parts

- They show a firm with the name `Firma Demo`.
- Each NIP, PESEL and bank account has just ones.
- Each keeps its right check digits, so the checks still pass.
- So no one can take them for real ones.
- Each tax account has the bank's code first.
- Then it holds the NIP, with just ones.
- The firm has one client in Ireland: `Example Client Ltd`.
- Each month, it sends that client one bill with no VAT.
- The firm bills the client 12,000 zł a month at first.
- From the fifth month, it bills the client 13,000 zł.
- `contract.json` holds the same rates.
- Each month, the firm pays two bills of its own.
- In one month, the firm buys a new PC.
- The books cover the 9 months up to last month.
- Our own code works out the sums that the provider would show.
- So `Kontrola` gives each month a tick.
- The `KSeF` files hold the same XML that our code builds.
- Each PDF file has the word `DEMO`.
- The bank file has two lines.
- `demo.test.ts` signs in and checks that each screen gets data.
