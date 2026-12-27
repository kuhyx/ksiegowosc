# The tax agent gives you the law and cites it

The agent knows the tax law of Poland and the facts of this firm.
It reads the law from a library on this PC.
It cites each rule it puts to work.
It can also run our checks on the books.
Then it tells you what to fix.

## You ask the agent in Claude Code

- You start Claude Code in this repo.
- You ask it a tax point, like `Czy muszę wysłać ZAW-NR?`.
- We give the agent its rules in the skill `polski-podatnik`.
- We keep that skill in `.claude/skills/polski-podatnik/SKILL.md`.
- The file `.mcp.json` lists the tools of the library for the agent.
- Claude Code asks you once if it may start that server.
- You may also ask "did I do it all right?".
- Then the agent runs our checks.
- It lists what holds and what you must fix.

## The agent cites a source for each point

- A rule from an act shows its part of the act.
- It shows the act and its place in the `Dz.U.` too.
- It shows the date of the text as well.
- We show a case: `art. 22p ust. 4 PIT (Dz.U. 2026 poz. 592, tekst jednolity z 2026-04-30)`.
- A ruling of the MF shows its code, its date and its link.
- A note from `docs/legal` shows its file and its part.
- It shows the day we checked the note as well.
- The agent tells you when the library has no source for a point.
- A ruling holds the MF just for the firm that asked for it.
- So the agent cites the act first.

## The library holds acts, notes and rulings

- We keep the library in `~/.local/share/ksiegowosc/legal.db`.
- That file holds the SQLite data.
- The library cuts each act into parts: one per article.
- It cuts a long article in parts per `ust.` or per `§`.
- It holds the PIT act, the VAT act and the tax code.
- It holds the code of tax crimes and both ZUS acts.
- It holds the law of firms and the act on flat tax.
- It holds the MF rules on interest and on tax transfers.
- It reads each act from `data/sources`, as the text of a PDF.
- We get each PDF from the Sejm.
- It also holds each part of each note in `docs/legal`.
- It keeps each MF ruling that the agent got.
- It finds a word with any end, since it looks for the stem.

## You keep the library fresh

```sh
bun tools/legal-rag/src/cli.ts build              # it reads the acts and the notes once more
bun tools/legal-rag/src/cli.ts fetch-acts         # it asks the Sejm for a new text of each act
bun tools/legal-rag/src/cli.ts sync               # it gets the last MF rulings on our points
bun tools/legal-rag/src/cli.ts search <words>     # it shows the parts that hold the words
bun tools/legal-rag/src/cli.ts rulings <words> 5  # it gets the 5 last MF rulings on the words
bun tools/legal-rag/src/cli.ts status             # it lists each source and the date of its text
```

- `fetch-acts` warns you when the Sejm has a new text.
- Then you put its new place and date in `tools/legal-rag/src/acts.ts`.
- You run `build` each time you change a note.

## The library calls two hosts and no third host

- It asks `api.sejm.gov.pl` for the texts of the acts.
- It asks `eureka.mf.gov.pl` for the rulings of the MF.
- Each host needs no key.
- A test checks each host name in the code.
- A check never shows a NIP or a PESEL to the agent.
- The checks just read the books, and they send no data.

## You can ask the agent in the app too

- The tab `Zapytaj` sends your point to `/api/ask` on the server.
- The server runs Claude Code (`claude -p`) with the model `opus`.
- So each point counts on your Claude plan, and you need no API key.
- Claude Code gets no shell, no files and no web.
- It gets just the tools of the library, and the same skill.
- The server can still use a key in `~/.config/ksiegowosc/anthropic_key`.
- You pick that route with `KSIEGOWOSC_AGENT=api`.
- `KSIEGOWOSC_MODEL` picks a new model for each route.

## Zapytaj with the PC off (Android)

The order is the PC, then Claude on the phone (the `claude-phone` app, with the owner's own login), then the small
local model there. The page on the PC and a phone without that app behave as before.

- The phone first asks `/api/health`. No answer: the PC never got the question, so the phone may answer it. A request
  that broke after that may still run on the PC, so it waits there under the same id (the server runs an id once).
  A 5xx answer from the server also lets the phone answer. Any other refusal is shown.
- A question the phone answers leaves the offline queue, so the PC never answers it too.
- The phone keeps a copy of the legal library (`/api/legal`, signed in, Wi-Fi only, at most once a day, checked by
  SHA-256, swapped in whole). Its search is the PC's (`tools/legal-rag/search-cases.json` holds both to it).
- Every cite in a phone answer is compared with the units that were sent; an unknown one gets `[niesprawdzone]`. With
  no copy, or no matching unit, only Claude may answer and the answer says it was not checked. A cite that matches
  does not mean the answer reads the provision correctly.
- The small model gets three units, cut short. Its answer is shown only when it cites them and every number in it
  (digits or words: amounts, rates, terms) stands in them; else the question waits for the PC.
  A date is checked as day and month together; numbering of articles and points backs nothing.
- A question left with the phone when the app stopped is withdrawn there before the PC gets it; until the
  withdrawal arrives it waits.
- `run_check` on the books works only on the PC.
- The phone's prompts are made from `SKILL.md` by `bun apps/server/src/phone-prompt.ts`; a test fails when they drift.
