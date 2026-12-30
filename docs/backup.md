# How we back up the books

## The law wants the books kept five years

- `Art. 86 § 1` of the `Ordynacja podatkowa` says: keep the books till the tax debt dies.
- `Art. 70 § 1` sets that term at five years.
- The end of the year the tax fell due starts the count.
- So we keep the books of `2026` to the end of `2032`, or more.
- This PC holds the one copy, so one dead disk would lose them.

## The tool makes a backup each night

- `tools/backup` packs the folders with `tar` and `zstd`.
- It locks the pack with `age`, to each key in `~/.config/ksiegowosc/backup-age-recipients`.
- It packs `~/.local/share/ksiegowosc`: the provider data and the test files.
- It packs `~/.config/ksiegowosc` too.
- It packs `data/` of the repo, where we keep the law texts.
- It packs each file that `sources` names in `~/.config/ksiegowosc/backup.json`.
- So the few files of some other app can go in too: write each path from your home.
- It leaves out the key, since that key can read the packs.
- It writes each pack to `~/data/ksiegowosc-backups` first, as a `.partial` file.
- Then it drops the `.partial` end.
- So a crash leaves no pack that looks good.
- A timer runs it each night at `02:30`.
- The tool keeps each pack of the last 60 days.
- After that it keeps the first pack of each month, for good.
- The tool drops no provider copy and no file of the books.
- So the last pack holds all the data from the first day.

## A test checks the last pack each month

- A second timer runs the test on day 1 of each month, at `03:30`.
- It reads the last pack with the key, in a spare folder.
- It checks that each file in the pack and the live file match.
- A lost file makes the test fail.
- We let a file change since the night, since the books move on.
- `due` warns you when the last pack has aged more than two days.
- A first run on a spare folder puts every file back.

## You must keep the key in a safe place

- We keep the key in `~/.config/ksiegowosc/backup-age-key.txt`.
- You must put a copy of that key off this PC.
- With no key, no one can read a pack.
- `ksiegowosc backup restore-line` prints one line to keep in your password app.
- That line holds the key and the Google client.
- So a new PC needs just one paste.
- You keep that line off the Drive and off this disk.

## A pass phrase guards a spare copy of the line

- You may lose the line, so the tool can lock a spare copy.
- `ksiegowosc backup key-copy` asks you for a pass phrase twice.
- You pick four or more words that no one would guess as a set.
- The tool needs at least 16 signs.
- `age` locks the line with that phrase as `restore-line.age`.
- The tool reads the copy once more to test it.
- It puts the copy in each backup spot on this PC.
- It sends the copy to the Drive.
- The phone gets it too, when the app starts at home.
- Each night the tool sends it to the Drive once more.
- So the Drive gets back a lost copy.
- A thief with the copy needs the phrase too.
- So you need a phrase that is hard to guess.
- You can read the copy with plain `age -d restore-line.age` too.
- The line holds the Google client too.
- A new Google client makes a new line.
- `ksiegowosc backup status` tells you when the copy holds an old line.
- Then you run `key-copy` once more.

## The tool sends a copy to Google Drive too

- The same disk holds the packs and the books.
- So the tool sends each pack to Google Drive as well.
- Google blocks the shared sign in of `rclone` now.
- Google ends it in `2026` too.
- So the link needs a Google client of your own.
- You set it up once, with one command:

```sh
ksiegowosc backup offsite
```

- `gdrive` in `~/.config/ksiegowosc/backup.json` names the link and the folder.
- It looks like `my-drive:my-backups`.
- The env var `KSIEGOWOSC_GDRIVE` wins over it.
- Some of your other tools may keep a Google app already.
- You list their client files in `googleClientFiles` of `~/.config/ksiegowosc/backup.json`.
- Each path starts at your home folder.
- If such a file is there, the tool takes it.
- Then you skip the five steps that come next.
- You must keep that client in Google.
- If you drop it, the tool can not send the packs.
- With no such file, the tool shows you five Google links.
- It says what to click on each.
- You make a Google app and turn on the Drive API.
- You set up the sign in screen of the app.
- You make the app public, or the sign in stops after 7 days.
- Then you make a client of the type "Desktop app" and save its JSON.
- The tool checks `~/Downloads` for the JSON.
- Then the tool does the rest.
- A JSON with no client code makes the tool ask you for it.
- The tool hides that code as you type it.
- Google asks you to sign in once.
- `rclone` gets the right to see its own files, and no more.
- So it can not read the rest of your Drive.
- The tool sends the packs and tests the last one there.
- At the end it prints the line for your password app.
- Each night after that, the tool sends the pack to the Drive too.
- If the net is down one night, the next night sends the lost packs.
- The Drive keeps the packs of the last 7 days.
- It also keeps the first pack of each month, for good.
- Google gives you `15 GB` for free.
- The packs of one year fill a small part of it.
- Each pack stays locked, so Google can not read it.
- A plug-in disk works too: add its folder as `{"dirs": ["/mnt/disk/ksiegowosc"]}`.
- The tool reads each of these lists from `~/.config/ksiegowosc/backup.json`.

## The phone keeps a copy too

- The Android app gets the last pack each time you start it at home.
- It does that on a home net with no data cap.
- It gets one when its own copy is a week old.
- It gets one when a new month starts too.
- It puts the pack in `Documents/ksiegowosc` on the phone.
- Android lets no app touch the files of some other app there.
- So a new app takes `ksiegowosc-2` when an old one left its files.
- The folder with the highest number has the new packs.
- The folder keeps the packs with the app gone too.
- An old Android gets the folder of the app.
- The phone keeps the two last packs.
- The phone holds no key.
- So a thief with the phone can not read the books.
- A pack is big, so a SIM gets no pack.
- A new PC can use that pack: copy it to `~/Downloads`.

## A new PC gets the books back with no work

- You copy the repo to `~/src/ksiegowosc` and start `./run.sh`.
- It sees no books on the PC.
- It asks you if it should get them back.
- You paste the line from your password app.
- With no line, you leave the field blank and type the pass phrase.
- The tool then hunts for the file `restore-line.age`.
- It checks this PC, a plug-in disk and `~/Downloads`.
- You can get that file from the Drive web page or the phone.
- The tool checks a plug-in disk for the last pack.
- It checks `~/Downloads` and the Drive too.
- A pack from the phone works too: copy it to `~/Downloads`.
- Google asks you to sign in when the Drive holds the only pack.
- The tool finds the right folder on the Drive by the packs in it.
- Google may ask twice, when `gdrive` in your books has a name of your own.
- The tool puts each file back and tests it with the pack.
- The tool keeps each file.
- First it moves each file with new text to a safe spot.
- It puts them in `~/.local/share/ksiegowosc-before-restore/`.
- Then the tool turns the backup of each night on again.
- A PC that has books stops the tool, unless you add `--force`.

## You run it like this

```sh
ksiegowosc backup init           # it makes the key once and turns on the timers
ksiegowosc backup run            # it makes one backup now
ksiegowosc backup restore-test   # it reads the last pack and checks it
ksiegowosc backup status         # it shows the last pack in each place
ksiegowosc backup offsite        # once: it links Google Drive, sends the packs, tests them
ksiegowosc backup remote-test    # it gets the last pack from the Drive and reads it
ksiegowosc backup restore        # a new PC: it gets the books back
ksiegowosc backup restore-line   # it prints the line for your password app
ksiegowosc backup key-copy       # it locks a spare copy of the line with a pass phrase
```
