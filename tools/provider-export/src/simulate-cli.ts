// ksiegowosc simulate: the official worked examples and a made-up year through our tax code, set against a
// reference (simulate.ts, docs/simulate.md). Dry: it reads no provider data and sends nothing. Exit 1 on a difference.
import { formatChecks, ok, officialChecks, syntheticChecks } from "./simulate";

export async function run(_argv: string[] = [], log: (s: string) => void = console.log): Promise<number> {
  const all = [...officialChecks(), ...(await syntheticChecks())];
  log(formatChecks(all));
  return all.every(ok) ? 0 : 1;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
