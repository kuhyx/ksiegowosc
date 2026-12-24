# Each month, you check the books before you file

The command `bun tools/provider-export/src/cli.ts check` shows the books of last month.
You may name a month too, like `check 2026-11`.
It reads the last snapshot and sends no data out.

## The tool warns you when a sum jumps

- The tool sets each sum next to its twin from the month before.
- It warns you when the sum moves more than `30%` and more than `100 zł`.
- It also warns you when a sum starts from zero.
- We keep the code in `packages/domain/src/anomaly.ts`.
- A sum that goes from `100.00` to `200.00 zł` gets a warning.
- A firm that starts in the middle of a month has a part month, so the next one may jump.

## You sign off six points for each month

- The tool lists the six points, from KSeF to the bank.
- When each point holds, you run `check 2026-11 ok`.
- The tool keeps the day in `~/.config/ksiegowosc/checklist.json`.
- Then the tool shows you that day each time you check that month.
