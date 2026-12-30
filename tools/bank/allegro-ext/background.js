// ksiegowosc-allegro (docs/spending.md): once a day, while the browser is open, the page Kupione opens in a background
// tab (never focused); content.js reads it, and the text goes to ksiegowosc over native messaging (allegro-host.ts).
// Allegro's bot shield stops any other browser, so it runs in yours, with your login. It sends nothing elsewhere.
// A failed try leaves its tab open for you and is tried again a day later; storage "said" keeps what the last got.
// The browser reads these files at its start: a change here takes effect at the next one (reload() would disable it).
const PAGE = "https://allegro.pl/moje-allegro/zakupy/kupione#ksiegowosc";
const HOST = "pl.ksiegowosc.allegro";
const HOUR = 60 * 60 * 1000;

async function due() {
  const { last = 0, tried = 0, said } = await chrome.storage.local.get(["last", "tried", "said"]);
  const now = Date.now();
  if (now - tried < 20 * HOUR || (await chrome.alarms.get("allegro"))) return; // a try already set stays as set
  if (now - last > 20 * HOUR || said?.error) chrome.alarms.create("allegro", { delayInMinutes: 3 });
}

chrome.runtime.onInstalled.addListener(due);
chrome.runtime.onStartup.addListener(due);
chrome.windows.onCreated.addListener(due); // helium-resident keeps the browser running with no window: ask at the next one
chrome.alarms.clear("week"); // the weekly alarm of version 0.2
chrome.alarms.create("check", { periodInMinutes: 6 * 60 }); // every 6 hours: a day since the last try?
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== "allegro") return due();
  if (!(await chrome.windows.getAll({ windowTypes: ["normal"] })).length) return; // no window, no tab: "No current window"
  const { left } = await chrome.storage.local.get("left"); // yesterday's tab, if no one looked at it
  const old = left === undefined ? undefined : await chrome.tabs.get(left).catch(() => undefined);
  if (old?.url?.endsWith("#ksiegowosc")) chrome.tabs.remove(left); // tab ids start over with the browser: only ours
  chrome.tabs.create({ url: PAGE, active: false });
});

// Orders in, from the background's tab (closed then) or a visit of your own: done for the day. No orders in the
// background's tab (a login, Allegro's check): it stays open for you, and once the orders show there they come in.
chrome.runtime.onMessage.addListener((m, sender) => {
  if (typeof m?.allegro !== "string") return;
  const tab = sender.tab?.id, now = Date.now();
  const done = (said) => {
    if (said.error) return m.auto && chrome.storage.local.set({ tried: now, said, left: tab });
    chrome.storage.local.set({ tried: now, last: now, said });
    chrome.storage.local.remove("left");
    if (m.auto && tab !== undefined) chrome.tabs.remove(tab);
  };
  if (!m.allegro) return done({ error: "no orders on the page: logged out of Allegro, or its check?", title: m.title, head: m.head });
  chrome.runtime.sendNativeMessage(HOST, { text: m.allegro }, (r) => done(r ?? { error: chrome.runtime.lastError?.message }));
});
