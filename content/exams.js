// FixForFlex: your upcoming exams from the datesheet, as a small box on FLEX's home page.
// The datesheet is found and read in the background (content/datesheet-sync.js).
(() => {
  const isHome = () => [...document.querySelectorAll(".m-portlet__head-text")]
    .some((h) => /University Information/i.test(h.textContent));
  if (!isHome()) return;
  chrome.runtime.sendMessage({ type: "ds-refresh" }, () => void chrome.runtime.lastError);

  const KEYS = ["dsExams", "dsAccount", "dsCheckedAt", "dsHideSignin"];
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function render(st) {
    document.querySelector(".ffx-exams")?.remove();
    const anchor = document.querySelector(".m-portlet");
    if (!anchor) return;
    const box = el("div", "ffx-exams");
    const ds = st.dsExams;
    const upcoming = ds ? ds.exams.filter((e) => new Date(e.date + "T00:00") >= today()) : [];

    if (ds && upcoming.length) {
      const head = el("div", "ffx-exams-head");
      head.append(el("b", "", "Exams"), el("span", "ffx-exams-title", ds.title));
      const a = el("a", "ffx-exams-link", "Sheet");
      a.href = ds.url; a.target = "_blank"; a.rel = "noopener";
      head.append(a);
      box.append(head);
      for (const e of upcoming) {
        const d = new Date(e.date + "T00:00");
        const days = Math.round((d - today()) / 864e5);
        const row = el("div", "ffx-exam" + (days <= 1 ? " ffx-exam-soon" : ""));
        row.append(
          el("span", "ffx-exam-date", d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })),
          el("span", "ffx-exam-time", e.time),
          el("span", "ffx-exam-course", `${e.code}  ${e.title || ""}`.trim()),
          el("span", "ffx-exam-left", days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days`),
        );
        box.append(row);
      }
    } else if (st.dsCheckedAt && !st.dsAccount && !st.dsHideSignin) {
      // No FAST Google account signed in to this browser: one quiet line, which can be closed.
      const line = el("div", "ffx-exams-note");
      const a = el("a", "", "Sign in with your FAST Google account");
      a.href = "https://accounts.google.com/AddSession"; a.target = "_blank"; a.rel = "noopener";
      const x = el("button", "ffx-exams-x", "×");
      x.title = "Hide";
      x.addEventListener("click", () => chrome.storage.local.set({ dsHideSignin: true }));
      line.append(a, document.createTextNode(" to see your exam datesheet here."), x);
      box.append(line);
    } else return;
    anchor.parentNode.insertBefore(box, anchor);
  }

  chrome.storage.local.get(KEYS, render);
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "local" && KEYS.some((k) => ch[k])) chrome.storage.local.get(KEYS, render);
  });
})();
