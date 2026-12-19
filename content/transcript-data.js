// FixForFlex: the Transcript for the GPA Planner (sgpa.js), saved in the browser.
// FLEX answers background requests for the Transcript with a redirect to its sign-in page (following it ends
// your session), so this never requests it. A copy is saved whenever the Transcript page is open
// (transcript.js); when there's none, it's a day old, or it lacks this semester, background.js opens the
// Transcript in a background tab for a few seconds (at most once every 30 minutes) and closes it again.
// The page gets an "ffx-transcript" event whenever a newer copy is saved.
(() => {
  "use strict";
  if (globalThis.ffxTranscript) return;
  const KEY = "ffxTranscript", VERSION = 1, DAY_MS = 24 * 3600 * 1000;
  const TERM_NO = { spring: 1, summer: 2, fall: 3 };
  const CODE_RE = /\b([A-Z]{2,4})\s*-?\s*(\d{3,4})\b/;
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const num = (s) => { const m = String(s == null ? "" : s).replace(/,/g, "").match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const termId = (name) => { const m = String(name).toLowerCase().match(/(spring|summer|fall)\D{0,12}(\d{4})/); return m ? `${m[2]}${TERM_NO[m[1]]}` : ""; };
  const load = (k) => new Promise((r) => { try { chrome.storage.local.get(k, (o) => r(o && o[k])); } catch (_) { r(null); } });
  const put = (o) => { try { chrome.storage.local.set(o); } catch (_) {} };
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[KEY] && changes[KEY].newValue) document.dispatchEvent(new CustomEvent("ffx-transcript"));
    });
  } catch (_) {}

  function parse(doc) {
    let boxes = [...doc.querySelectorAll(".m-section__content > .row > .col-md-6")].filter((b) => b.querySelector("table"));
    if (!boxes.length) boxes = [...doc.querySelectorAll("table")]
      .filter((t) => [...t.querySelectorAll("th")].some((th) => /grade/i.test(txt(th))))
      .map((t) => t.closest("[class*='col-']") || t.parentElement);
    const sems = [];
    boxes.forEach((box) => {
      const table = box.querySelector("table");
      if (!table) return;
      const heads = [...table.querySelectorAll("thead th, tr:first-child th")].map((th) => txt(th));
      const col = (re, d) => { const i = heads.findIndex((h) => re.test(h)); return i < 0 ? d : i; };
      const c = { code: col(/code/i, -1), cr: col(/crd|credit|cr\.?\s*hr/i, 3), gr: col(/grade/i, 4), ty: col(/type/i, 6), nm: col(/name|title/i, -1) };
      const rows = [];
      table.querySelectorAll("tbody tr").forEach((tr) => {
        const td = tr.children;
        if (!td[c.gr] || tr.querySelector("th")) return;
        const cell = c.code >= 0 ? td[c.code] : [...td].find((x) => CODE_RE.test(txt(x).toUpperCase())) || td[0];
        const m = txt(cell).toUpperCase().match(CODE_RE);
        rows.push({ code: m ? m[1] + m[2] : txt(cell).toUpperCase().replace(/[^A-Z0-9]/g, ""), name: c.nm >= 0 ? txt(td[c.nm]) : "", credits: num(txt(td[c.cr])) || 0,
          counts: !/non\s*credit/i.test(txt(td[c.ty])), grade: txt(td[c.gr]).toUpperCase() });
      });
      const all = txt(box);
      const pick = (re) => { const m = all.match(re); return m ? parseFloat(m[1]) : NaN; };
      const head = box.querySelector("h1,h2,h3,h4,h5,h6");
      let name = head ? txt(head) : "";
      if (!termId(name)) { const m = all.match(/(spring|summer|fall)\D{0,12}\d{4}/i); if (m) name = m[0]; }
      sems.push({ name: name.toLowerCase(), id: termId(name), rows, cgpa: pick(/CGPA\s*:?\s*([\d.]+)/i), earned: pick(/Cr\.?\s*Ernd\s*:?\s*([\d.]+)/i) });
    });
    return sems;
  }

  // Ask background.js to open the Transcript in a background tab (it decides if it's too soon).
  function refresh() {
    try {
      chrome.runtime.sendMessage({ type: "ffx-open-transcript" }, (r) => {
        void chrome.runtime.lastError;
        console.info(`[FixForFlex] Transcript: ${r && r.ok ? "opening it in a background tab to read it" : "not opened now" + (r && r.why ? ` (${r.why})` : "")}`);
      });
    } catch (_) {}
    return Promise.resolve(null);
  }
  globalThis.ffxTranscript = {
    // The saved copy straight away (refreshed in the background when a day old), else one fresh read.
    async get() {
      const saved = await load(KEY);
      if (saved && saved.v === VERSION && saved.sems && saved.sems.length) {
        if (Date.now() - saved.at > DAY_MS) refresh();
        return saved;
      }
      refresh();
      throw new Error("no saved Transcript yet (reading it in a background tab)");
    },
    // The saved copy doesn't have this semester: read it again (background.js allows once every 30 minutes).
    refresh, _parse: parse,
  };
})();

// The old expected-scaling feature saved its data under "ffxScaling"; it's gone, so clear it.
try { chrome.storage.local.remove("ffxScaling"); } catch (_) {}
