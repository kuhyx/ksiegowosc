// "Moje dane": the visitor's firm, invoices and costs, a file out and in. Plain HTML above the Flutter app.
import { Buffer } from "buffer";
import * as books from "./books";
import { save } from "./disk";
import { files } from "./memfs";

type Field = [name: string, label: string, type?: string, options?: [string, string][]];
const FIRM: Field[] = [["name", "Nazwa firmy"], ["owner", "Imię"], ["surname", "Nazwisko"], ["nip", "NIP (10 cyfr)"], ["street", "Ulica i numer"],
  ["code", "Kod pocztowy"], ["city", "Miasto"], ["zus", "Twój rachunek ZUS (NRS), potrzebny w Przelewach"], ["start", "Początek firmy (od 2026)", "date"],
  ["form", "Forma opodatkowania", "select", [["regular", "Skala podatkowa"], ["linear", "Podatek liniowy 19%"], ["lump", "Ryczałt 12%"]]]];
const SALE: Field[] = [["number", "Numer faktury"], ["date", "Data", "date"], ["client", "Nabywca (firma za granicą)"], ["country", "Kraj nabywcy (np. DE)"], ["taxId", "Numer VAT nabywcy"], ["net", "Netto (zł)", "number"],
  ["paid", "Zapłacona", "checkbox"]];
const COST: Field[] = [["number", "Numer faktury"], ["date", "Data", "date"], ["seller", "Sprzedawca"], ["nip", "NIP sprzedawcy"],
  ["net", "Netto (zł)", "number"], ["vat", "VAT (zł)", "number"]];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

export function panel(today: () => string): void {
  const dialog = el("dialog", { id: "data" });
  let changed = false, problem = "";
  const act = async (what: () => void) => {
    try {
      what();
      problem = "";
      changed = true;
      await save();
    } catch (e) {
      problem = (e as Error).message;
    }
    render();
  };
  const button = (text: string, on: () => void, cls = "") => el("button", { type: "button", textContent: text, className: cls, onclick: on });

  function form(fields: Field[], value: Record<string, unknown>, submit: string, on: (v: any) => void) {
    const inputs = fields.map(([name, label, type = "text", options]) => {
      const input = type === "select"
        ? el("select", { name }, ...options!.map(([v, t]) => el("option", { value: v, textContent: t })))
        : el("input", { name, type, ...(type === "number" ? { step: "0.01", min: "0", inputMode: "decimal" } : {}) });
      if (type === "checkbox") (input as HTMLInputElement).checked = !!value[name];
      else if (value[name] !== undefined) input.value = String(value[name]);
      return el("label", { className: type === "checkbox" ? "check" : "" }, el("span", { textContent: label }), input);
    });
    const f = el("form", {}, ...inputs, el("button", { textContent: submit, className: "btn-primary" }));
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = Object.fromEntries(fields.map(([name, , type]) => {
        const i = f.elements.namedItem(name) as HTMLInputElement;
        return [name, type === "checkbox" ? i.checked : type === "number" ? Number(i.value) : i.value.trim()];
      }));
      void act(() => on(v));
    };
    return f;
  }

  const list = (kind: "sale" | "cost", items: { number: string; date: string; net: number }[], who: (i: any) => string) =>
    el("ul", {}, ...items.map((i, n) => el("li", {}, el("span", { textContent: `${i.number} · ${i.date} · ${who(i)} · ${i.net.toFixed(2)} zł` }),
      button("Usuń", () => void act(() => books.remove(kind, n, today()))))));
  const part = (title: string, ...kids: Node[]) => el("details", {}, el("summary", { textContent: title }), ...kids);

  function takeFile() {
    const input = el("input", { type: "file", accept: ".json,application/json" });
    input.onchange = async () => {
      const text = await input.files?.[0]?.text();
      if (text === undefined) return;
      void act(() => {
        let kept: { app?: string; files?: [string, string | null][] };
        try { kept = JSON.parse(text); } catch { kept = {}; }
        if (kept.app !== "ksiegowosc" || !kept.files?.some(([p]) => p === "/visitor/.config/ksiegowosc/site.json")) {
          throw new Error("To nie jest plik zapisany z tej strony.");
        }
        files.clear();
        files.set("/", { data: null, mtime: 0 });
        for (const [p, d] of kept.files) files.set(p, { data: d === null ? null : Buffer.from(d, "base64"), mtime: Date.now() });
        // Any write marks the disk as changed, so save() keeps what was read.
        books.saveFirm(books.firm(), today());
      });
    };
    input.click();
  }

  function giveFile() {
    const all = [...files].map(([p, n]) => [p, n.data && n.data.toString("base64")]);
    const url = URL.createObjectURL(new Blob([JSON.stringify({ app: "ksiegowosc", files: all })], { type: "application/json" }));
    el("a", { href: url, download: `ksiegowosc-${today()}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function render() {
    const open = [...dialog.querySelectorAll("details")].map((d) => d.open);
    const f = books.firm();
    dialog.replaceChildren(
      el("header", {}, el("h2", { textContent: "Moje dane" }), button("Zamknij", () => dialog.close())),
      el("p", { textContent: "Wszystko zostaje w tej przeglądarce. Na start widzisz zmyśloną firmę." }),
      el("p", { className: "problem", textContent: problem }),
      part("Firma", form(FIRM, f as never, "Zapisz firmę", (v) => books.saveFirm(v, today())),
        el("p", { textContent: "Własna firma od zera: wypełnij pola wyżej i wybierz:" }),
        button("Zacznij z pustymi księgami", () => {
          const i = dialog.querySelector("form")!;
          const v = Object.fromEntries(new FormData(i)) as never;
          if (confirm("Usunąć obecne faktury i koszty z tej przeglądarki?")) void act(() => books.empty(v, today()));
        })),
      part("Faktury sprzedaży", el("p", { textContent: "Aplikacja liczy tylko usługi dla firm z zagranicy (art. 28b, stawka „np”)." }), form(SALE, { date: today(), country: "DE" }, "Dodaj fakturę", (v) => books.addSale(v, today())),
        list("sale", books.sales(), (i) => i.client)),
      part("Koszty", form(COST, { date: today() }, "Dodaj koszt", (v) => books.addCost(v, today())), list("cost", books.costs(), (i) => i.seller)),
      part("Plik z danymi", button("Zapisz do pliku", giveFile), button("Wczytaj z pliku", takeFile),
        button("Przywróć przykład", () => { if (confirm("Zastąpić swoje dane przykładem?")) void act(() => books.sample(today())); })),
    );
    dialog.querySelectorAll("details").forEach((d, i) => { d.open = open[i] ?? false; });
  }

  dialog.onclose = () => { if (changed) location.reload(); };
  document.getElementById("bar")!.append(button("Moje dane", () => { problem = ""; render(); dialog.showModal(); }, "btn-primary"));
  document.body.append(dialog);
}
