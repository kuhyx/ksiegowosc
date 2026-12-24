// For the tests: a made-up copy of the Allegro page "Kupione" (no real orders, names or sums).

/** One order as the page shows it: title, day, seller, each item with its price, the sum, then its status. */
const order = (title: string, day: string, items: [string, number, string][], total: string, status = "Przesyłka odebrana") => [
  `Zaznacz zakup: ${title}`, `${day}, 10:00`, "Od ", "", "SPRZEDAWCA", "", "",
  ...items.flatMap(([name, qty, unit]) => [name, "Gwarancja najniższej ceny", `${qty} × ${unit} zł`, `${unit} zł`]),
  "Razem z dostawą", "", `${total} zł`, "Szczegóły zakupu", "", status, "Oceń sprzedającego", "",
].join("\n");

export const PAGE = ["Moje zakupy", "Filtry", "",
  order("Produkt Testowy A", "3 gru 2026", [["Produkt Testowy A", 5, "10,00"]], "50,00"),
  order("Produkt Anulowany", "1 gru 2026", [["Produkt Anulowany", 1, "200,00"]], "200,00", "Zakup anulowany"),
  order("Produkt Testowy B oraz 1 inny produkt", "20 lis 2026", [["Produkt Testowy B", 4, "10,00"], ["Produkt Testowy C", 3, "20,00"]], "100,00"),
  order("Produkt Testowy B", "2 paź 2025", [["Produkt Testowy B", 4, "25,00"]], "100,00"),
  order("Coś bez daty", "wczoraj", [["Coś", 1, "1,00"]], "1,00"),
  "Zaznacz zakup: Bez ceny\n5 sty 2026, 10:00\nSzczegóły zakupu",
  order("Produkt Testowy D", "16 cze 2024", [["Produkt Testowy D", 1, "1 000,00"]], "1 000,00"),
].join("\n");
