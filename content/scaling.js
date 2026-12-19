// ---- Transcript, read once and saved (shared with the GPA Planner in sgpa.js) ----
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
      const c = { code: col(/code/i, -1), cr: col(/crd|credit|cr\.?\s*hr/i, 3), gr: col(/grade/i, 4), ty: col(/type/i, 6) };
      const rows = [];
      table.querySelectorAll("tbody tr").forEach((tr) => {
        const td = tr.children;
        if (!td[c.gr] || tr.querySelector("th")) return;
        const cell = c.code >= 0 ? td[c.code] : [...td].find((x) => CODE_RE.test(txt(x).toUpperCase())) || td[0];
        const m = txt(cell).toUpperCase().match(CODE_RE);
        rows.push({ code: m ? m[1] + m[2] : txt(cell).toUpperCase().replace(/[^A-Z0-9]/g, ""), credits: num(txt(td[c.cr])) || 0,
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

// FixForFlex: expected scaling. FAST grades on the absolute scale, and at the end a teacher may add the
// same number of absolutes to every student's total ("scaling"). This learns, from your own past
// semesters, how much scaling a course gets for how the class did, and predicts it for a course now.
//
// Training data, per past course (all read with your own FLEX sign-in, nothing leaves the browser):
//   - your final total %          : that semester's Marks page (FLEX's own Total rows)
//   - class average %             : FLEX's class stats request for that course and term
//   - your final grade            : the Transcript
// The grade gives a band on the absolute scale (e.g. B = 74-77.99), so the scaling that must have been
// added is a range: band minus your total (never below 0). See fit() for the model. With no past
// courses there is no prediction at all. The data is saved and topped up with each new graded semester.
(() => {
  "use strict";
  const KEY = "ffxScaling";
  const VERSION = 2; // 2: Final sections without a Total row, item-based class average, no empty cache
  const REFRESH_MS = 3 * 24 * 3600 * 1000;
  const TERMS = { spring: 1, summer: 2, fall: 3 };
  // FAST absolute scale: lowest % for each grade.
  const MIN = { "A+": 90, A: 86, "A-": 82, "B+": 78, B: 74, "B-": 70, "C+": 66, C: 62, "C-": 58, "D+": 54, D: 50, F: -Infinity };
  const ORDER = ["F", "D", "D+", "C-", "C", "C+", "B-", "B", "B+", "A-", "A", "A+"];

  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const num = (s) => { const v = parseFloat(String(s == null ? "" : s).replace(/,/g, "")); return Number.isFinite(v) ? v : NaN; };
  const codeOf = (s) => { const m = String(s || "").toUpperCase().match(/\b([A-Z]{2,4})\s*-?\s*(\d{3,4})\b/); return m ? m[1] + m[2] : null; };
  const store = {
    get: (k) => new Promise((r) => chrome.storage.local.get(k, (o) => r(o[k]))),
    set: (k, v) => new Promise((r) => chrome.storage.local.set({ [k]: v }, r)),
  };
  const html = async (url) => {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return new DOMParser().parseFromString(await res.text(), "text/html");
  };

  // Band of scaling that must have been added for a total of `you` to become `grade`.
  function band(you, grade) {
    const i = ORDER.indexOf(grade);
    if (i < 0) return null;
    const lo = MIN[grade], hi = i < ORDER.length - 1 ? MIN[ORDER[i + 1]] : Infinity;
    const L = Math.max(0, lo - you), U = hi - you;
    // A grade lower than the total itself earns: not plain scaling (rounding, a penalty...), so skip it.
    return U <= 0 ? null : { L, U };
  }

  // Transcript: { "20243|CS1002": "B+" } for every course with a final grade (the saved copy, see above).
  async function grades() {
    const t = await globalThis.ffxTranscript.get();
    const out = {};
    t.sems.forEach((s) => {
      if (!s.id) return;
      s.rows.forEach((r) => { if (r.code && r.grade in MIN) out[`${s.id}|${r.code}`] = r.grade; });
    });
    return out;
  }

  async function classStats(courseId, sem) {
    try {
      const res = await fetch("/Student/GetClassAvg", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest" },
        body: new URLSearchParams({ CourseId: courseId, SemID: sem }),
      });
      const d = await res.json();
      return (Array.isArray(d) ? d[0] : d) || null;
    } catch (_) { return null; }
  }

  // Columns of a section table, found by header text (as in marks.js).
  function columns(table) {
    const map = {};
    [...(table.querySelector("thead tr")?.children || [])].forEach((th, i) => {
      const h = txt(th).toLowerCase();
      if (map.w == null && /weight/.test(h)) map.w = i;
      else if (map.o == null && /obtain/.test(h)) map.o = i;
      else if (map.t == null && /^total/.test(h)) map.t = i;
      else if (map.a == null && /average/.test(h)) map.a = i;
    });
    return map;
  }

  // One course on a past term's Marks page: your total and the class average, as % of the weight.
  // A section with FLEX's own Total row uses it ("best of N"); one without (often the Final) is added up
  // from its rows. The class average is FLEX's when it still serves it for that term, else it's added up
  // from the per-item class averages, the same way the Marks page does it.
  function course(pane) {
    let weight = 0, obt = 0, cw = 0, ce = 0, courseId = null;
    pane.querySelectorAll("table.sum_table").forEach((table) => {
      if (/grand/i.test(table.closest(".collapse")?.id || "")) return;
      const c = columns(table);
      if (c.w == null || c.o == null || c.t == null) return;
      let rw = 0, ro = 0, aw = 0, ae = 0;
      table.querySelectorAll("tr.calculationrow").forEach((tr) => {
        const td = tr.children, w = num(txt(td[c.w])), o = num(txt(td[c.o])), t = num(txt(td[c.t]));
        const a = c.a != null ? num(txt(td[c.a])) : NaN;
        if (!(t > 0) || !Number.isFinite(w)) return;
        rw += w;
        if (Number.isFinite(o)) ro += (o / t) * w;
        if (a > 0) { aw += w; ae += (a / t) * w; }
      });
      const foot = table.querySelector('tr[class^="totalColumn_"]');
      let secW = rw, secO = ro;
      if (foot) {
        courseId = courseId || foot.className.match(/totalColumn_(\d+)/)?.[1];
        const fw = num(txt(foot.querySelector(".totalColweightage"))), fo = num(txt(foot.querySelector(".totalColObtMarks")));
        if (Number.isFinite(fw) && fw > 0) { secW = fw; secO = Number.isFinite(fo) ? fo : ro; }
      }
      weight += secW; obt += secO;
      if (aw > 0) { cw += secW; ce += (ae / aw) * secW; }
    });
    return { weight, obt, courseId, rowAvg: cw >= weight * 0.9 && weight > 0 ? (ce / cw) * weight : NaN };
  }

  // One past term's courses that have a final grade.
  async function term(sem, want, log) {
    const doc = await html(`/Student/StudentMarks?semid=${sem}`);
    const rows = [];
    for (const pane of doc.querySelectorAll("div.tab-pane[id]")) {
      const link = doc.querySelector(`a[href="#${CSS.escape(pane.id)}"]`);
      const code = codeOf(txt(link)) || codeOf(pane.id) || codeOf(txt(pane.querySelector("h5")));
      if (!code || !want.has(code)) { log.push(`${sem} ${code || pane.id}: not on the Transcript`); continue; }
      const c = course(pane);
      if (c.weight < 90) { log.push(`${sem} ${code}: only ${c.weight.toFixed(1)} weightage on FLEX`); continue; }
      let avg = NaN, from = "";
      if (c.courseId) {
        const d = await classStats(c.courseId, sem);
        const v = d ? num(d.CLASS_AVG) : NaN;
        if (v > 0) { avg = v; from = "FLEX"; }
      }
      if (!(avg > 0) && c.rowAvg > 0) { avg = c.rowAvg; from = "items"; }
      if (!(avg > 0)) { log.push(`${sem} ${code}: no class average`); continue; }
      rows.push({ sem, code, you: (c.obt / c.weight) * 100, avg: (avg / c.weight) * 100, from });
    }
    return rows;
  }

  // Past courses with what they teach: [{ sem, code, you, avg, grade, L, U }].
  // Only terms that gave something are remembered as read, so a term that failed is tried again.
  async function dataset() {
    const saved = await store.get(KEY);
    const ok = saved && saved.v === VERSION;
    if (ok && saved.data.length && Date.now() - saved.at < REFRESH_MS) return saved.data;
    const g = await grades();
    const done = new Set(ok ? saved.terms : []);
    const data = ok ? saved.data.slice() : [];
    const log = [];
    const bySem = {};
    for (const k of Object.keys(g)) { const [sem, code] = k.split("|"); (bySem[sem] = bySem[sem] || new Set()).add(code); }
    if (!Object.keys(bySem).length) log.push("no final grades found on the Transcript");
    for (const sem of Object.keys(bySem).sort()) {
      if (done.has(sem)) continue;
      try {
        let got = 0;
        for (const r of await term(sem, bySem[sem], log)) {
          const grade = g[`${sem}|${r.code}`], b = band(r.you, grade);
          if (b) { data.push({ ...r, grade, ...b }); got++; }
          else log.push(`${sem} ${r.code}: ${r.you.toFixed(1)}% but ${grade}, skipped`);
        }
        if (got) done.add(sem);
      } catch (e) { log.push(`${sem}: couldn't open its Marks page (${e && e.message})`); }
    }
    console.info(`[FixForFlex] Scaling: learned from ${data.length} past courses`, data.map((d) => `${d.sem} ${d.code}: ${d.you.toFixed(1)}% -> ${d.grade}, class ${d.avg.toFixed(1)}% (${d.from}), scaling ${d.L.toFixed(1)}-${Math.min(d.U, 99).toFixed(1)}`), log);
    await store.set(KEY, { v: VERSION, at: Date.now(), terms: [...done], data });
    return data;
  }

  // Two models, picked by how much data there is:
  //  - under 4 past courses (or class averages too alike to tell apart): the typical scaling you got
  //  - 4 or more: scaling = max(0, b * (T - class average %)), T and b fitted to every past range
  const predictWith = (m, avg) => (m.c != null ? m.c : Math.max(0, m.b * (m.T - avg)));

  function fit(data) {
    if (!data.length) return null; // nothing learned: no prediction at all
    const mids = data.map((d) => (d.L + Math.min(d.U, d.L + 4)) / 2);
    const avgs = data.map((d) => d.avg);
    if (data.length < 4 || Math.max(...avgs) - Math.min(...avgs) < 5) {
      return { c: mids.reduce((x, y) => x + y, 0) / mids.length };
    }
    let best = null, bestLoss = Infinity;
    for (let T = 30; T <= 95; T += 0.5) {
      for (let b = 0; b <= 2 + 1e-9; b += 0.02) {
        let loss = 1e-3 * b * b; // only breaks ties, towards the flatter line
        for (const d of data) {
          const p = predictWith({ T, b }, d.avg);
          const miss = p < d.L ? d.L - p : p > d.U ? p - d.U : 0;
          loss += miss * miss;
        }
        if (loss < bestLoss) { bestLoss = loss; best = { T, b }; }
      }
    }
    return best;
  }

  let model = null;
  async function load() {
    if (model) return model;
    model = (async () => {
      let data = [];
      try { data = await dataset(); } catch (e) { console.warn("[FixForFlex] scaling data", e); }
      const m = fit(data);
      return m ? { ...m, n: data.length } : null;
    })();
    return model;
  }

  // Expected scaling, in absolutes, for a course whose class average is `avgPct` % so far.
  globalThis.ffxScaling = {
    async predict(avgPct) {
      if (!Number.isFinite(avgPct)) return null;
      const m = await load();
      if (!m) return null;
      return { scaling: Math.min(25, predictWith(m, avgPct)), n: m.n };
    },
    _fit: fit, _band: band, // for tests
  };
})();
