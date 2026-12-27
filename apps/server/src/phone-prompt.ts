// The phone's prompts for Zapytaj (docs/agent.md) have one source: SKILL.md and prompt() of ask-cli.ts.
// `bun apps/server/src/phone-prompt.ts` writes them into the app; phone-prompt.test.ts fails when the two drift.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prompt } from "./ask-cli";

const root = join(import.meta.dir, "../../..");
export const OUT = join(root, "apps/app/lib/phone/prompt_gen.dart");
const SKILL = join(root, ".claude/skills/polski-podatnik/SKILL.md");

const SUFFIX = `## On the phone
You run on the phone because the PC cannot answer. You have no tools: you cannot search the library, run a check on
the books or run a command, whatever the rules above say. The units of the law library that match the question are in
the prompt under "Przepisy z biblioteki". Cite ONLY those units, copied as their heading names them; when they do not
answer the question, say "nie znalazłem przepisu" and that the PC should be asked. Questions about the state of the
books ("sprawdź mnie") need the PC: say so. Answer in the user's language (Polish by default), short.`;

const NO_UNITS = `There are no units with this question: the phone has no copy of the law library, or nothing in it matched.
Say at the start that the answer was not checked against the law library.`;

const LOCAL = `Odpowiadasz po polsku, bardzo krótko. Masz tylko przepisy podane niżej. Zacytuj dosłownie fragment, który
odpowiada na pytanie, podaj jego nagłówek dokładnie tak, jak jest napisany, i wyjaśnij go prostymi słowami.
Nie podawaj żadnych kwot, stawek ani terminów, których nie ma w tych przepisach. Gdy przepisy nie odpowiadają
na pytanie, napisz: nie znalazłem przepisu.`;

/** The skill without what needs tools: the introduction, the hard rules and the firm. */
export function parts(skill: string): string {
  const body = skill.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
  const [intro, ...sections] = body.split(/^(?=## )/m);
  const keep = ["## Hard rules", "## The firm"].map((h) => {
    const s = sections.find((x) => x.startsWith(h));
    if (!s) throw new Error(`SKILL.md has no section "${h}"`);
    return s.trim();
  });
  return [intro!.trim(), ...keep].join("\n\n");
}

const dart = (name: string, text: string) => {
  if (text.includes("'''")) throw new Error(`${name} cannot be a Dart raw string`);
  return `const ${name} = r'''\n${text}''';\n`;
};

export function phonePromptDart(skill = readFileSync(SKILL, "utf8")): string {
  const example = prompt("{pytanie 3}", [{ q: "{pytanie 1}", a: "{odpowiedź 1}" }, { q: "{pytanie 2}", a: "{odpowiedź 2}" }]);
  return [
    "// Made by apps/server/src/phone-prompt.ts from SKILL.md: do not edit, run it again.\n// ignore_for_file: unnecessary_raw_strings\n",
    dart("phoneSystem", `${parts(skill)}\n\n${SUFFIX}`),
    dart("phoneNoUnits", NO_UNITS),
    dart("phoneLocalSystem", LOCAL),
    dart("phonePromptExample", example),
  ].join("\n");
}

if (import.meta.main) writeFileSync(OUT, phonePromptDart());
