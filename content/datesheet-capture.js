// FixForFlex: picks up an exam datesheet link when you open it, so a datesheet email you have
// already read still counts (background reads only unread mail). Runs on Gmail and Google Sheets.
// Only a link is passed on, to FixForFlex's own background (content/datesheet-sync.js).
(() => {
  const DS_RE = /date\s*-?\s*sheet/i;
  const FAST = /[\w.+-]+@([a-z0-9-]+\.)*nu\.edu\.pk/i;
  const sent = new Set();
  const send = (url, title) => {
    if (sent.has(url)) return;
    sent.add(url);
    try { chrome.runtime.sendMessage({ type: "ds-link", url, title }); } catch (_) {}
  };

  // A sheet whose name says "date sheet", opened from anywhere (email, WhatsApp, …).
  if (location.hostname === "docs.google.com") {
    const look = () => {
      const title = document.title.replace(/\s*-\s*Google (Sheets|Drive)$/i, "");
      if (DS_RE.test(title)) send(location.href, title);
    };
    setTimeout(look, 1500);
    setTimeout(look, 6000);
    return;
  }

  // Gmail, signed in as a FAST account: an open email about a datesheet with a Sheets link in it.
  let timer;
  const scan = () => {
    if (!FAST.test(document.title)) return;
    const subject = (document.querySelector("h2.hP") || {}).textContent || "";
    document.querySelectorAll(".a3s").forEach((body) => {
      if (!DS_RE.test(subject + " " + body.textContent)) return;
      body.querySelectorAll('a[href*="spreadsheets"]').forEach((a) => {
        let href = a.href;
        try { const u = new URL(href); if (u.searchParams.get("q")) href = u.searchParams.get("q"); } catch (_) {}
        if (/^https:\/\/docs\.google\.com\/spreadsheets\//.test(href)) send(href, subject.trim());
      });
    });
  };
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(scan, 1200); })
    .observe(document.documentElement, { childList: true, subtree: true });
})();
