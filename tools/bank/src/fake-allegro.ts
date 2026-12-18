// For the tests: a made-up copy of the Allegro page "Kupione" (no real orders, names or sums).

/** One order as the page shows it: title, day, seller, each item with its price, the sum, then its status. */
const order = (title: string, day: string, items: [string, number, string][], total: string, status = "Przesyłka odebrana") => [
  `Zaznacz zakup: ${title}`, `${day}, 10:00`, "Od ", "", "SPRZEDAWCA", "", "",
  ...items.flatMap(([name, qty, unit]) => [name, "Gwarancja najniższej ceny", `${qty} × ${unit} zł`, `${unit} zł`]),
  "Razem z dostawą", "", `${total} zł`, "Szczegóły zakupu", "", status, "Oceń sprzedającego", "",
].join("\n");

export const PAGE = ["Moje zakupy", "Filtry", "",
  order("Klawiatura Testowa K100 USB", "3 gru 2026", [["Klawiatura Testowa K100 USB", 5, "11,00"]], "55,00"),
  order("Myszka Gamer X", "1 gru 2026", [["Myszka Gamer X", 1, "199,00"]], "199,00", "Zakup anulowany"),
  order("Żel pod prysznic Test 500 ml oraz 1 inny produkt", "20 lis 2026", [["Żel pod prysznic Test 500 ml", 4, "12,00"], ["Klawiatura biurowa TESTA K100 czarna", 3, "18,00"]], "102,00"),
  order("Żel pod prysznic Test 500 ml", "2 paź 2025", [["Żel pod prysznic Test 500 ml", 4, "12,50"]], "50,00"),
  order("Coś bez daty", "wczoraj", [["Coś", 1, "1,00"]], "1,00"),
  "Zaznacz zakup: Bez ceny\n5 sty 2026, 10:00\nSzczegóły zakupu",
  order("Laptop Testowy 15", "16 cze 2024", [["Laptop Testowy 15", 1, "1 999,00"]], "1 999,00"),
].join("\n");
