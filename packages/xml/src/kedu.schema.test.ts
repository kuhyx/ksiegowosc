// The official ZUS KEDU 5.7 schema (EWD spec 2.27) is fetched and checksummed like the MF ones (xsd.ts).
// The ZUS sample DRA from its test data set (zus-sample-DRA.xml, made-up firm) must pass it with xmllint.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { ensureKeduXsd } from "./xsd";

const xmllint = Bun.which("xmllint");
const XSD = xmllint ? await ensureKeduXsd().catch((e) => (console.warn(`KEDU schema tests skipped: ${e}`), "")) : "";
const check = (xml: string | Uint8Array) =>
  Bun.spawnSync([xmllint!, "--noout", "--nonet", "--schema", XSD, "-"], { stdin: typeof xml === "string" ? Buffer.from(xml) : xml });

test.skipIf(!xmllint || !XSD)("the ZUS sample DRA passes KEDU 5.7, and a broken one fails", async () => {
  const sample = await Bun.file(join(import.meta.dir, "../schema/kedu57/zus-sample-DRA.xml")).text();
  expect(sample).toContain('xmlns="http://www.zus.pl/2026/KEDU_5_7"');
  const ok = check(sample);
  expect(ok.stderr.toString()).toContain("validates");
  expect(ok.exitCode).toBe(0);
  expect(check(sample.replace("<p1>5213017228</p1>", "<p1>52130</p1>")).exitCode).not.toBe(0);
});
