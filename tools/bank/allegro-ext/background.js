// ksiegowosc-allegro (docs/spending.md): once a week, while Helium is open, the page Kupione opens in a background
// tab (never focused); content.js reads it, and the text goes to ksiegowosc over native messaging (allegro-host.ts).
// Allegro's bot shield stops any other browser, so it runs in yours, with your login. It sends nothing elsewhere.
const PAGE = "https://allegro.pl/moje-allegro/zakupy/kupione#ksiegowosc";
const HOST = "pl.ksiegowosc.allegro";
const DAY = 24 * 60 * 60 * 1000;

async function due() {
  const { last = 0 } = await chrome.storage.local.get("last");
  if (Date.now() - last > 7 * DAY) chrome.alarms.create("allegro", { delayInMinutes: 3 });
}
chrome.runtime.onInstalled.addListener(due);
chrome.runtime.onStartup.addListener(due);
chrome.alarms.create("week", { periodInMinutes: 6 * 60 }); // checks every 6 hours whether a week has passed
chrome.alarms.onAlarm.addListener((a) => (a.name === "allegro" ? chrome.tabs.create({ url: PAGE, active: false }) : due()));

chrome.runtime.onMessage.addListener((m, sender) => {
  if (typeof m?.allegro !== "string") return;
  const done = (said) => {
    if (m.auto) chrome.storage.local.set({ last: Date.now(), said });
    if (m.auto && sender.tab?.id !== undefined) chrome.tabs.remove(sender.tab.id);
  };
  if (!m.allegro) return done({ error: "no orders on the page: logged out of Allegro?" });
  chrome.runtime.sendNativeMessage(HOST, { text: m.allegro }, (r) => done(r ?? { error: chrome.runtime.lastError?.message }));
});
