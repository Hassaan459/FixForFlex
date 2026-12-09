// FixForFlex: the Transcript, read once and saved (used by the GPA Planner in sgpa.js).
// FLEX can be very slow, so: a long wait, two retries, and the last good copy saved in the browser.
// A saved copy is used straight away and refreshed in the background when it's older than 12 hours;
// the page gets an "ffx-transcript" event when a fresh copy arrives.
(() => {
  "use strict";
  if (globalThis.ffxTranscript) return;
  const KEY = "ffxTranscript", VERSION = 1, STALE_MS = 12 * 3600 * 1000, WAIT_MS = 60000;
  const TERM_NO = { spring: 1, summer: 2, fall: 3 };
  const CODE_RE = /\b([A-Z]{2,4})\s*-?\s*(\d{3,4})\b/;
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const num = (s) => { const m = String(s == null ? "" : s).replace(/,/g, "").match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const termId = (name) => { const m = String(name).toLowerCase().match(/(spring|summer|fall)\D{0,12}(\d{4})/); return m ? `${m[2]}${TERM_NO[m[1]]}` : ""; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = () => new Promise((r) => { try { chrome.storage.local.get(KEY, (o) => r(o && o[KEY])); } catch (_) { r(null); } });
  const put = (v) => { try { chrome.storage.local.set({ [KEY]: v }); } catch (_) {} };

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

  async function fetchOnce() {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), WAIT_MS);
    try {
      const res = await fetch("/Student/Transcript", { credentials: "include", signal: ctl.signal });
      if (!res.ok) throw new Error("FLEX answered HTTP " + res.status);
      if (/\/login/i.test(res.url)) throw new Error("FLEX sent the sign-in page (signed out?)");
      const sems = parse(new DOMParser().parseFromString(await res.text(), "text/html"));
      if (!sems.length) throw new Error("no semesters found on the Transcript page (layout changed?)");
      return sems;
    } catch (e) {
      throw e && e.name === "AbortError" ? new Error(`FLEX took more than ${WAIT_MS / 1000}s to send the Transcript`) : e;
    } finally { clearTimeout(timer); }
  }
  let running = null;
  function refresh() {
    if (running) return running;
    running = (async () => {
      let last;
      for (let i = 0; i < 3; i++) {
        try {
          const sems = await fetchOnce();
          const v = { v: VERSION, at: Date.now(), sems };
          put(v);
          console.info(`[FixForFlex] Transcript read: ${sems.length} semesters (${sems.map((x) => x.name || "?").join(", ")})`);
          document.dispatchEvent(new CustomEvent("ffx-transcript"));
          return v;
        } catch (e) {
          last = e;
          console.warn(`[FixForFlex] Transcript: try ${i + 1} of 3 failed: ${e && e.message ? e.message : e}`);
          if (/sign-in page|layout/.test(String(e && e.message))) break; // waiting won't help
          if (i < 2) await sleep(4000 * (i + 1));
        }
      }
      throw last;
    })().finally(() => { running = null; });
    return running;
  }
  globalThis.ffxTranscript = {
    // The saved copy if there is one (refreshed in the background when old), else a fresh read.
    async get() {
      const saved = await get();
      if (saved && saved.v === VERSION && saved.sems && saved.sems.length) {
        if (Date.now() - saved.at > STALE_MS) refresh().catch(() => {});
        return saved;
      }
      return refresh();
    },
    refresh, _parse: parse,
  };
})();

// The old expected-scaling feature saved its data under "ffxScaling"; it's gone, so clear it.
try { chrome.storage.local.remove("ffxScaling"); } catch (_) {}
