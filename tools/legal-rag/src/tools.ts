// The tools the tax agent may call (MCP server and /api/ask use the same list).
// Every answer carries its citations: the unit, the act with its Dz.U. place and text date, or the ruling's signature and link.
import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { citation, type Hit, search, stats } from "./db";
import type { Fetch } from "./eureka";
import { fetchRulings } from "./library";

const REPO = join(import.meta.dir, "../../..");

export interface Tool { name: string; description: string; inputSchema: Record<string, unknown> }

const str = (description: string) => ({ type: "string", description });
export const TOOLS: Tool[] = [
  { name: "search_law", description: "Search Polish tax law (PIT, VAT, Ordynacja podatkowa, KKS, ZUS acts, Prawo przedsiębiorców, ryczałt, MF rules), this project's legal notes and saved rulings. Ask in Polish legal words (e.g. 'miejsce świadczenia usług podatnik'), or name a unit ('art. 22p ust. 4 PIT', 'art. 6 PIT'). Returns units with ready citations.",
    inputSchema: { type: "object", properties: { query: str("words or a unit name"), k: { type: "number", description: "how many (default 8)" },
      kind: { type: "string", enum: ["act", "note", "ruling"], description: "only this kind" } }, required: ["query"] } },
  { name: "get_provision", description: "Full text of a unit, e.g. 'art. 27f ust. 2 PIT' or 'art. 117ba OP' (all ustępy).",
    inputSchema: { type: "object", properties: { cite: str("unit name") }, required: ["cite"] } },
  { name: "search_rulings", description: "Fetch the newest MF rulings (EUREKA: interpretacje indywidualne/ogólne, objaśnienia) for a question, save them, and return their signatures, dates, theses and links.",
    inputSchema: { type: "object", properties: { query: str("Polish words"), n: { type: "number", description: "how many (default 5, max 10)" } }, required: ["query"] } },
  { name: "library_status", description: "Which acts, notes and rulings the library holds, with the date of each text.",
    inputSchema: { type: "object", properties: {} } },
  { name: "run_check", description: "Run one of this project's checks on the user's real books (read only): 'check' (month alerts and checklist), 'gate' (cutover gate: our numbers vs the provider), 'due' (what is due), 'wl' (Biała lista check of big costs), 'pay' (tax transfers due).",
    inputSchema: { type: "object", properties: { what: { type: "string", enum: ["check", "gate", "due", "wl", "pay"] }, arg: str("optional: YYYY-MM or YYYY-MM-DD") }, required: ["what"] } },
];

const show = (h: Hit, full: boolean) => `■ ${citation(h)}\n${full ? h.text : h.snippet}`;

const CHECKS: Record<string, string[]> = {
  check: ["tools/provider-export/src/cli.ts", "check"], due: ["tools/provider-export/src/cli.ts", "due"],
  wl: ["tools/provider-export/src/cli.ts", "wl"], pay: ["tools/provider-export/src/cli.ts", "pay"],
  gate: ["tools/test-month/src/gate-cli.ts"],
};

/** Hide a NIP or PESEL from the output of a check: the agent never needs them. */
export const maskIds = (s: string) => s.replace(/\b\d{11}\b/g, "<PESEL>").replace(/\b\d{10}\b/g, "<NIP>").replace(/\b\d{3}-\d{3}-\d{2}-\d{2}\b/g, "<NIP>");

/** What a tool may reach outside: EUREKA (fetch) and the checks (spawn); tests pass fakes. */
export interface ToolDeps { fetch?: Fetch; spawn?: typeof Bun.spawnSync }

export async function callTool(db: Database, name: string, a: Record<string, unknown>, deps: ToolDeps = {}): Promise<string> {
  if (name === "search_law") {
    const hs = search(db, String(a.query ?? ""), Math.min(Number(a.k ?? 8), 40), a.kind as never);
    return hs.length ? hs.map((h) => show(h, hs.length <= 3)).join("\n\n") : "Nothing found. Try other legal words, or search_rulings.";
  }
  if (name === "get_provision") {
    const hs = search(db, String(a.cite ?? ""), 40);
    return hs.length ? hs.map((h) => show(h, true)).join("\n\n") : "No such unit. Use search_law.";
  }
  if (name === "search_rulings") {
    const heads = await fetchRulings(db, String(a.query ?? ""), Math.min(Number(a.n ?? 5), 10), deps.fetch);
    return heads.length ? heads.map((h) => `■ ${h.sig} (${h.kind}, ${h.date}) https://eureka.mf.gov.pl/informacje/podglad/${h.id}\n${h.title}`).join("\n\n")
      + "\n\nSaved: search_law with kind 'ruling' finds their full text." : "EUREKA found nothing.";
  }
  if (name === "library_status") return stats(db).map((s) => `${s.kind}\t${s.source}\t${s.n} units\t${s.date}`).join("\n");
  if (name === "run_check") {
    const cmd = CHECKS[String(a.what)];
    if (!cmd) throw new Error("unknown check");
    const arg = a.arg ? String(a.arg) : undefined;
    if (arg && !/^\d{4}-\d{2}(-\d{2})?$/.test(arg)) throw new Error("arg must be YYYY-MM or YYYY-MM-DD");
    const p = (deps.spawn ?? Bun.spawnSync)([process.execPath, ...cmd, ...(arg ? [arg] : [])], { cwd: REPO, stdout: "pipe", stderr: "pipe" });
    return maskIds(`${p.stdout.toString()}${p.stderr.toString()}`.slice(0, 12000)) || `exit ${p.exitCode}`;
  }
  throw new Error(`unknown tool ${name}`);
}
