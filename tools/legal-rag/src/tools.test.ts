import { expect, test } from "bun:test";
import { openDb, upsert } from "./db";
import { callTool, TOOLS } from "./tools";

const lib = () => {
  const db = openDb(":memory:");
  const act = { kind: "act" as const, source: "PIT", ref: "Dz.U. 2026 poz. 592", url: "u", date: "2026-04-30" };
  upsert(db, [{ ...act, cite: "art. 1 PIT", text: "Ustawa reguluje podatek dochodowy." }, { ...act, cite: "art. 2 PIT", text: "Podatek dochodowy nie obejmuje rolnictwa." },
    ...[3, 4, 5].map((n) => ({ ...act, cite: `art. ${n} PIT`, text: `Przepis ${n} o dochodowy.` }))]);
  return db;
};

// A fake EUREKA: one ruling per search; GET of a ruling returns a short text.
const eureka = (empty = false) => async (url: string) => ({ status: 200, json: async () =>
  url.includes("/wyszukiwarka/") ? { results: empty ? [] : [{ ID_INFORMACJI: "5", SYG: "SIG-5", DT_WYD: "2026-11-30", TEZA: "Teza", KATEGORIA_INFORMACJI: "Objaśnienia" }] }
  : { dokument: { fields: [{ key: "TRESC", value: "Treść" }] } } });

test("tools: search_law shows a snippet for many hits and full text for few; misses say what to do", async () => {
  const db = lib();
  expect(await callTool(db, "search_law", { query: "podatek", k: 1 })).toBe("■ art. 1 PIT (Dz.U. 2026 poz. 592, tekst jednolity z 2026-04-30)\nUstawa reguluje podatek dochodowy.");
  expect(await callTool(db, "search_law", { query: "dochodowy", kind: "act" })).toContain("[dochodowy]"); // 5 hits: snippets
  expect(await callTool(db, "search_law", { query: "dochodowy", kind: "note" })).toStartWith("Nothing found.");
  expect(await callTool(db, "search_law", {})).toStartWith("Nothing found.");
  expect(await callTool(db, "get_provision", { cite: "art. 2 PIT" })).toContain("nie obejmuje rolnictwa");
  expect(await callTool(db, "get_provision", {})).toBe("No such unit. Use search_law.");
  expect(await callTool(db, "library_status", {})).toBe("act\tPIT\t5 units\t2026-04-30");
  await expect(callTool(db, "rm_rf", {})).rejects.toThrow("unknown tool rm_rf");
  expect(TOOLS.length).toBe(5);
});

test("tools: search_rulings saves what EUREKA returns (fake fetch, never the network)", async () => {
  const db = lib();
  const out = await callTool(db, "search_rulings", { query: "ulga", n: 50 }, { fetch: eureka() });
  expect(out).toBe("■ SIG-5 (Objaśnienia, 2026-11-30) https://eureka.mf.gov.pl/informacje/podglad/5\nTeza\n\nSaved: search_law with kind 'ruling' finds their full text.");
  expect(await callTool(db, "search_law", { query: "Treść", kind: "ruling" })).toContain("SIG-5");
  expect(await callTool(db, "search_rulings", {}, { fetch: eureka(true) })).toBe("EUREKA found nothing.");
});

test("tools: run_check runs only a known check, with a date arg only, output masked; nothing real runs", async () => {
  const db = lib();
  const calls: { cmd: string[]; cwd?: string }[] = [];
  const spawn = ((cmd: string[], o: { cwd?: string }) => {
    calls.push({ cmd, cwd: o.cwd });
    return { stdout: Buffer.from(cmd.includes("due") ? "NIP 1234567890 due\n" : ""), stderr: Buffer.from(""), exitCode: 3 };
  }) as unknown as typeof Bun.spawnSync;
  expect(await callTool(db, "run_check", { what: "due", arg: "2026-11" }, { spawn })).toBe("NIP <NIP> due\n");
  expect(calls[0]!.cmd.slice(1)).toEqual(["tools/provider-export/src/cli.ts", "due", "2026-11"]);
  expect(await callTool(db, "run_check", { what: "gate" }, { spawn })).toBe("exit 3");
  expect(calls[1]!.cmd.slice(1)).toEqual(["tools/test-month/src/gate-cli.ts"]);
  await expect(callTool(db, "run_check", { what: "wl", arg: "; rm -rf /" }, { spawn })).rejects.toThrow("arg must be");
  await expect(callTool(db, "run_check", { what: "rm" }, { spawn })).rejects.toThrow("unknown check");
  expect(calls.length).toBe(2);
});
