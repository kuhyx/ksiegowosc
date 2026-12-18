// The page Kupione: once it has loaded, "Pokaż więcej" a few times when the background opened it (#ksiegowosc),
// then its text to background.js. A visit of your own sends what you see, too; the same orders never count twice.
(async () => {
  const auto = location.hash === "#ksiegowosc";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(4000);
  for (let i = 0; auto && i < 5; i++) {
    const more = [...document.querySelectorAll("button")].find((b) => /pokaż więcej/i.test(b.textContent));
    if (!more) break;
    more.click();
    await sleep(2500);
  }
  const text = document.body.innerText;
  if (auto || text.includes("Zaznacz zakup:")) chrome.runtime.sendMessage({ allegro: text.includes("Zaznacz zakup:") ? text : "", auto });
})();
