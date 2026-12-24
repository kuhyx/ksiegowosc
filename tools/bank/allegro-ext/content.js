// The page Kupione: Allegro draws the order list a while after the page loads, so wait for it (up to 90 s), then
// "Pokaż więcej" a few times when the background opened it (#ksiegowosc), and the text to background.js. A visit of
// your own sends what you see, too; the same orders never count twice. With no orders, the title and the first lines
// go along (storage "said"), to tell a login page or Allegro's bot check from a slow page.
// The tab is hidden, where the browser runs timers about once a minute: so it waits on the page's own changes, with
// one timer as the limit, never on a chain of short sleeps.
(async () => {
  const auto = location.hash === "#ksiegowosc";
  const orders = () => document.body.innerText.includes("Zaznacz zakup:"); // what shows: not the page's scripts
  const size = () => document.body.innerText.length;
  /** Until ok(), checked at each change of the page, or ms. */
  const until = (ok, ms) => new Promise((done) => {
    if (ok()) return done();
    const end = () => (seen.disconnect(), clearTimeout(limit), done());
    const seen = new MutationObserver(() => ok() && end());
    const limit = setTimeout(end, ms);
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await until(orders, 90_000);
  for (let i = 0; auto && orders() && i < 5; i++) {
    const more = [...document.querySelectorAll("button")].find((b) => /pokaż więcej/i.test(b.textContent));
    if (!more) break;
    const before = size();
    more.click();
    await until(() => size() > before, 30_000);
  }
  if (!auto && !orders()) return;
  const text = document.body.innerText;
  chrome.runtime.sendMessage({ allegro: orders() ? text : "", auto, title: document.title, head: text.slice(0, 300) });
})();
