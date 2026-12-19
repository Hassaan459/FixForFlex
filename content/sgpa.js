// GPA Planner: its own tab next to the course codes on the Marks page.
//  - One card per course. Each section is one row: obtained / total, filled in from FLEX and editable.
//    A partly graded section counts what's graded and predicts the rest. Anything not on FLEX yet (the
//    Final, a Project...) is a row you add, with its own weightage. A Final row is there to start with,
//    carrying whatever weightage is still missing from 100.
//  - Quiz has a best-of dropdown, and a small arrow that opens each quiz with its own editable marks.
//  - Scaling per course: + (marks added) or × (multiplied), one at a time, as in the Grade Planner.
//  - Each course's expected grade uses FAST's absolute scale. A course that isn't fully planned yet
//    is predicted at the same percentage on everything still to come (dashed grade, as in the planner).
//  - At the bottom: expected SGPA, and expected CGPA using your past semesters from the Transcript
//    page (read in the background the first time the tab opens). Credits come from there too. Credits,
//    current CGPA and credits so far can all be typed over.
//  Everything you type is remembered in this browser, per semester and course.
// Course data comes from content/marks.js (globalThis.ffxMarks), which runs just before this file.
(() => {
  "use strict";

  const M = globalThis.ffxMarks;
  if (!M) { console.warn("[FixForFlex] GPA Planner: marks.js didn't load"); return; }
  const POINTS = { "A+": 4, A: 4, "A-": 3.67, "B+": 3.33, B: 3, "B-": 2.67, "C+": 2.33, C: 2, "C-": 1.67, "D+": 1.33, D: 1, F: 0 };
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const num = (s) => { const m = String(s == null ? "" : s).replace(/,/g, "").match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const n2 = (v) => String(+(+v).toFixed(2));
  const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : "–");
  const fin = (v) => Number.isFinite(v);
  const codeKey = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---- Saved plans: { [semester]: { [course code]: { cr, vals: { [section]: marks }, extra: [{ name, exp, w }], add, mul } } } ----
  const KEY = "mwGpaPlanner";
  const semSel = document.getElementById("SemId");
  const semId = new URLSearchParams(location.search).get("semid") || (semSel && semSel.value) || "default";
  let store = {};
  try { store = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (_) { store = {}; }
  const saved = () => (store[semId] = store[semId] || {});
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (_) {} };
  const toNum = (v) => (v == null || v === "" ? NaN : +v);
  const fromNum = (v) => (fin(v) ? v : null);

  // ---- Transcript: past semesters (for CGPA) and this semester's credit hours ----
  const TERMS = { 1: "spring", 2: "summer", 3: "fall" };
  const semName = () => {
    const opt = semSel && [...semSel.options].find((o) => o.value === semId);
    if (opt) return txt(opt).toLowerCase();
    return /^\d{5}$/.test(semId) ? `${TERMS[semId.slice(4)] || ""} ${semId.slice(0, 4)}` : "";
  };
  let transcript = null; // null: not read yet; false: couldn't read it; else { past: [...], now, all }
  let transcriptAsked = false;
  // The Transcript comes from transcript-data.js (globalThis.ffxTranscript): a saved copy, read again in the
  // background now and then with a single gentle request.
  function useTranscript(t) {
    const sems = t.sems;
    // This semester is picked by the courses themselves: the latest semester holding most of this page's
    // course codes (more than half). A term name or id alone once matched the wrong semester, so it is only
    // a tie-break. No such semester (e.g. a copy saved before you registered): unknown, shown as "–".
    const want = semName(), wantId = /^\d{5}$/.test(semId) ? semId : "";
    const termOk = (x) => (wantId && x.id === wantId) || (want && x.name.replace(/\s+/g, " ").includes(want));
    let at = -1, best = 0;
    sems.forEach((x, i) => {
      const n = courses.filter((c) => x.rows.some((r) => r.code === c.key || sameName(c.name, r.name))).length;
      if (n > best || (n === best && n > 0 && (termOk(x) || !termOk(sems[at])))) { best = n; at = i; }
    });
    if (!courses.length || best * 2 <= courses.length) at = -1;
    console.info(`[FixForFlex] GPA Planner: this semester is "${at < 0 ? "unknown" : sems[at].name}" (${best} of ${courses.length} courses)`);
    // Not on the saved copy (e.g. saved before you registered): read the Transcript again, gently.
    if (at < 0 && globalThis.ffxTranscript && globalThis.ffxTranscript.refresh) globalThis.ffxTranscript.refresh();
    const graded = (x) => x.rows.some((r) => r.grade in POINTS);
    // Past semesters: the ones before this one by term (any page order), or by position when terms can't be read.
    const byTerm = at >= 0 && sems.every((x) => /^\d{5}$/.test(x.id));
    const past = at < 0 ? sems.filter(graded) : byTerm ? sems.filter((x) => x.id < sems[at].id).sort((p, q) => (p.id < q.id ? -1 : 1)) : sems.slice(0, at);
    transcript = { past, now: at < 0 ? null : sems[at], all: byTerm ? [...sems].sort((p, q) => (p.id < q.id ? -1 : 1)) : sems, sure: at >= 0 };
  }
  async function readTranscript() {
    try {
      if (!globalThis.ffxTranscript) throw new Error("transcript-data.js didn't load");
      useTranscript(await globalThis.ffxTranscript.get());
    } catch (e) {
      console.warn("[FixForFlex] GPA Planner: couldn't read the transcript:", e && e.message ? e.message : e);
      transcript = false;
    }
  }
  // Latest graded attempt of every course before this semester (a retake replaces the old grade).
  const pastCourses = () => {
    const latest = new Map();
    if (!transcript) return latest;
    transcript.past.forEach((s) => s.rows.forEach((r) => {
      if (r.counts && r.grade in POINTS && r.credits > 0) latest.set(r.code, { credits: r.credits, qp: POINTS[r.grade] * r.credits });
    }));
    return latest;
  };
  const transcriptCgpa = () => {
    if (!transcript || !transcript.past.length) return NaN;
    const last = transcript.past[transcript.past.length - 1];
    if (fin(last.cgpa) && last.cgpa > 0) return last.cgpa;
    let c = 0, q = 0; pastCourses().forEach((v) => { c += v.credits; q += v.qp; });
    return c ? q / c : NaN;
  };
  const transcriptCredits = () => { let c = 0; pastCourses().forEach((v) => { c += v.credits; }); return transcript && transcript.past.length ? c : NaN; };
  // This semester's row for a course; if the Transcript doesn't list this semester, the course's latest row anywhere.
  // A course whose code doesn't match (FLEX writes it differently on the two pages) is matched by its name.
  // Same name, or one is the start of the other at a word break ("Holy Quran I" / "Holy Quran I/Intro..."
  // but never "Holy Quran I" / "Holy Quran II").
  const nameKey = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  const sameName = (x, y) => {
    const p = nameKey(x), k = nameKey(y);
    if (p.length < 6 || k.length < 6) return false;
    const [a, b] = k.length <= p.length ? [k, p] : [p, k];
    return a === b || b.startsWith(a + " ");
  };
  const transcriptRow = (code, name) => {
    if (!transcript) return null;
    const byName = (r) => sameName(name, r.name);
    const look = (s) => s && (s.rows.find((r) => r.code === code) || s.rows.find(byName));
    const r = look(transcript.now);
    if (r || transcript.now) return r || null;
    for (let i = transcript.all.length - 1; i >= 0; i--) { const r = look(transcript.all[i]); if (r) return r; }
    return null;
  };

  // ---- Courses ----
  const linkFor = (pane) => document.querySelector(`a[href$="#${CSS.escape(pane.id)}"]`);
  let courses = [];
  const readCourses = () => M.courses.map(({ pane, cats, raw }) => {
    const link = linkFor(pane);
    const title = txt(pane.querySelector("#accordion > h5, h5"));
    const code0 = (link ? txt(link) : "") || title.split(/[-\s]/)[0] || pane.id;
    // Just the course code when the tab says more ("CS2001 - Data Structures").
    const cm = code0.toUpperCase().match(/\b([A-Z]{2,4})\s*-?\s*(\d{3,4})\b/);
    const code = cm && codeKey(code0) !== cm[1] + cm[2] ? cm[1] + cm[2] : code0;
    // "CS2001-Data Structures (BCS-3A)" -> "Data Structures"
    const name = title.replace(new RegExp("^\\s*" + code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*[-:]?\\s*", "i"), "").replace(/\s*\([^)]*\)\s*$/, "").trim();
    const secs = [];
    if (!raw) cats.forEach((r, i) => {
      const key = `${i}|${r.name}`;
      // Quiz: worked out from each quiz, with its own best-of (starts at what the Marks page has).
      if (r.bo && /quiz|lab/i.test(r.name) && r.bo.sectionW > 0) {
        secs.push({ key, name: r.name, total: r.bo.sectionW, quiz: r.bo });
        return;
      }
      const total = r.gradedWeight || r.weight;
      if (!(total > 0)) return;
      // Partly graded (e.g. 3 of 4 assignments marked): what's graded counts, the rest is predicted.
      const rest = r.pendingW;
      const partial = r.gradedWeight > 0 && rest > 0.004 && rest < total - 0.004 && Math.abs(r.rowWeight - total) <= total * 0.01;
      const filled = r.gradedWeight > 0 ? (partial ? total - rest : total) : 0;
      secs.push({ key, name: r.name, total, filled, real: filled > 0 ? Math.min(r.earned, filled) : NaN });
    });
    const listed = secs.reduce((a, s) => a + s.total, 0);
    const c = { pane, code, key: codeKey(code), name, raw, secs, listed, guessCr: /lab/i.test(name) || /^[A-Z]L\d/i.test(code) ? 1 : 3 };
    const st = saved()[c.key];
    c.state = st ? {
      cr: toNum(st.cr), vals: st.vals || {}, add: toNum(st.add), mul: toNum(st.mul), quiz: st.quiz || {},
      extra: (st.extra || []).map((p) => ({ name: p.name || "", exp: toNum(p.exp), w: toNum(p.w) })),
    } : {
      cr: NaN, vals: {}, add: NaN, mul: NaN, quiz: {},
      // A Final row to start with, carrying the weightage still missing from 100.
      extra: !raw && listed < 99.95 ? [{ name: "Final", exp: NaN, w: +(100 - listed).toFixed(2) }] : [],
    };
    return c;
  });

  const keep = (c) => {
    const s = c.state;
    saved()[c.key] = {
      cr: fromNum(s.cr), add: fromNum(s.add), mul: fromNum(s.mul),
      vals: Object.fromEntries(Object.entries(s.vals).filter(([, v]) => fin(v))),
      extra: s.extra.map((p) => ({ name: p.name, exp: fromNum(p.exp), w: fromNum(p.w) })),
      quiz: s.quiz,
    };
    save();
  };

  // Credits: what you typed, else the Transcript's, else a guess (1 for labs, 3 otherwise).
  const credits = (c) => {
    if (fin(c.state.cr)) return { cr: c.state.cr, from: "you" };
    const t = transcriptRow(c.key, c.name);
    if (t) return { cr: t.counts ? t.credits : 0, from: t.counts ? "transcript" : "noncredit" };
    return { cr: NaN, from: "unknown" }; // never guessed: shown as "–" until the Transcript is read or you type it
  };

  // Use the Marks page's assessment rules with the GPA Planner's own edits.
  function quizState(c, x) {
    const state = c.state.quiz[x.key] ||= { n: x.quiz.n, edits: {} };
    state.n = M.boSelection(state.n, x.quiz.rows.length);
    return state;
  }
  function quizCalc(c, x) {
    const q = quizState(c, x), b = x.quiz;
    const rows = b.rows.map((r, i) => {
      const e = q.edits[i];
      return fin(e) ? { ...r, o: e } : r;
    });
    const { earned, gradedWeight, dropped } = M.boCompute(rows, q.n, b.sectionW);
    return { real: earned, filled: gradedWeight, dropped: new Set(dropped.map((r) => r.i)) };
  }
  // A section as it stands: what's counted so far (real) out of how much of its weightage is graded (filled).
  const current = (c, x) => (x.quiz ? quizCalc(c, x) : { real: x.real, filled: x.filled, dropped: new Set() });
  const hasMarks = (c) => c.secs.some((x) => current(c, x).filled > 0);

  // A course's expected percentage and grade.
  function calc(c) {
    const s = c.state;
    let obt = 0, out = 0, blanks = 0, totalW = 0, typed = false;
    if (c.raw) {
      const v = s.vals.total;
      totalW = 100;
      if (fin(v)) { obt = v; out = 100; typed = true; } else blanks++;
    } else {
      c.secs.forEach((x) => {
        totalW += x.total;
        const v = s.vals[x.key];
        if (fin(v)) { obt += v; out += x.total; typed = true; return; } // your own total for the section
        const k = current(c, x);
        if (x.quiz) { const q = quizState(c, x); if (q.n !== (x.quiz.n || 0) || Object.keys(q.edits).length) typed = true; }
        if (k.filled > 0) { obt += k.real; out += k.filled; }
        if (k.filled < x.total - 0.004) blanks++; // the rest is predicted
      });
      s.extra.forEach((p) => {
        const w = fin(p.w) ? p.w : 0;
        totalW += w;
        if (fin(p.exp) && w > 0) { obt += p.exp; out += w; typed = true; } else if (w > 0) blanks++;
      });
    }
    let pct = out ? (obt / out) * 100 : NaN;
    const base = pct;
    // Scaling: what you typed.
    if (fin(pct) && fin(s.add)) pct += s.add;
    else if (fin(pct) && fin(s.mul)) pct *= s.mul;
    if (fin(pct)) pct = Math.max(0, Math.min(100, pct));
    const full = Math.abs(totalW - 100) < 0.05;
    const grade = fin(pct) ? M.gradeFor(pct) : null;
    return { obt, out, base, pct, grade, totalW, full, blanks, typed, predicted: !full || blanks > 0 };
  }

  // ---- The tab ----
  function build() {
    if (document.getElementById("mw-gpa")) return;
    courses = readCourses();
    if (!courses.length) console.warn("[FixForFlex] GPA Planner: no courses found on this page");
    if (!courses.length || document.getElementById("mw-gpa")) return;
    const first = courses.map((c) => linkFor(c.pane)).find(Boolean);
    if (!first) { console.warn("[FixForFlex] GPA Planner: couldn't find the course tabs"); return; }
    // The course tabs are usually <li><a></a></li>; if not, the link itself is the item.
    const li0 = first.closest("li") || first;
    const clean = (cls) => cls.split(/\s+/).filter((k) => k && !/^(active|show)$/.test(k)).join(" ");

    const tab = el("a", clean(first.className) + " mw-gpa-tab", "GPA Planner");
    const li = li0 === first ? tab : el("li", clean(li0.className));
    tab.href = "#mw-gpa";
    tab.setAttribute("role", "tab");
    tab.title = "Plan the rest of the semester and see your expected SGPA and CGPA";
    if (li !== tab) li.appendChild(tab);
    li0.parentElement.appendChild(li);

    const pane = el("div", clean(courses[0].pane.className) + " mw-gpa");
    pane.id = "mw-gpa";
    pane.setAttribute("role", "tabpanel");
    courses[0].pane.parentElement.appendChild(pane);
    console.info(`[FixForFlex] GPA Planner: tab added for ${courses.length} courses`);

    let filled = false;
    const open = () => {
      li0.parentElement.querySelectorAll("a").forEach((a) => { a.classList.remove("active", "show"); a.setAttribute("aria-selected", "false"); });
      tab.classList.add("active"); tab.setAttribute("aria-selected", "true");
      [...pane.parentElement.children].forEach((p) => { if (p !== pane) p.classList.remove("active", "show"); });
      pane.classList.add("active", "show");
      if (!filled) { filled = true; fill(pane); }
      if (!transcriptAsked) {
        transcriptAsked = true;
        readTranscript().then(() => pane._mwRefresh && pane._mwRefresh());
      }
    };
    // Our tab is switched by us; FLEX's own tabs still switch with Bootstrap, and hide this one.
    tab.addEventListener("click", (e) => { e.preventDefault(); e.stopImmediatePropagation(); open(); }, true);
    document.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest("a[href*='#']");
      if (!a || a === tab || !li0.parentElement.contains(a)) return;
      tab.classList.remove("active", "show"); tab.setAttribute("aria-selected", "false");
      pane.classList.remove("active", "show");
    }, true);
  }

  function fill(pane) {
    const head = el("div", "mw-wi");
    const reset = el("button", "mw-gp-reset", "Reset");
    reset.type = "button";
    reset.title = "Clear everything you typed on this tab";
    head.appendChild(reset);
    const h = el("h5", "", "GPA Planner");
    const list = el("div", "mw-gp-list");
    const sum = el("div", "card mw-gp-sum");
    pane.append(head, h, list, sum);

    ffxSetHTML(sum, `
      <div class="mw-stats">
        <div class="mw-stat mw-stat-main"><div class="mw-k">Expected SGPA</div><div class="mw-v mw-gp-sgpa">–</div><div class="mw-n mw-gp-sgpa-n">&nbsp;</div></div>
        <div class="mw-stat"><div class="mw-k">Expected CGPA</div><div class="mw-v mw-gp-cgpa">–</div><div class="mw-n mw-gp-cgpa-n">&nbsp;</div></div>
        <div class="mw-stat"><div class="mw-k">Current CGPA</div><div class="mw-v"><input type="number" step="any" min="0" max="4" class="mw-gp-bigin mw-gp-now" placeholder="–" aria-label="Current CGPA"></div>
          <div class="mw-n mw-gp-now-n">over <input type="number" step="any" min="0" class="mw-wi-input mw-gp-tiny mw-gp-pastcr" placeholder="–" aria-label="Credits counted in your CGPA so far"> credits</div><div class="mw-gp-now-src mw-hide"></div></div>
        <div class="mw-stat"><div class="mw-k">Credits</div><div class="mw-v mw-gp-cr">–</div><div class="mw-n mw-gp-cr-n">&nbsp;</div></div>
      </div>`);
    const q = (sel) => sum.querySelector(sel);

    const cards = courses.map((c) => courseCard(c, () => refresh()));
    cards.forEach((card) => list.appendChild(card.root));

    function refresh() {
      let cr = 0, qp = 0, planned = 0, predicted = false, allCr = 0, unknown = false, missing = false;
      const now = [];
      courses.forEach((c, i) => {
        const r = cards[i].update();
        const k = credits(c);
        if (fin(k.cr)) allCr += k.cr; else unknown = true;
        if (!fin(k.cr) && r.grade && (r.typed || hasMarks(c))) missing = true;
        if (!r.grade || !(k.cr > 0) || !r.typed && !hasMarks(c)) return;
        planned++;
        if (r.predicted) predicted = true;
        cr += k.cr; qp += POINTS[r.grade] * k.cr;
        now.push({ key: c.key, credits: k.cr, qp: POINTS[r.grade] * k.cr });
      });
      const counted = courses.filter((c) => credits(c).cr > 0).length;
      const sgpa = cr && !missing ? qp / cr : NaN;
      q(".mw-gp-sgpa").textContent = f2(sgpa);
      q(".mw-gp-sgpa-n").textContent = "\u00a0";
      q(".mw-gp-sgpa").title = predicted ? "Some courses aren't fully planned, so they're predicted at the same percentage on what's left" : "";
      // Credits: the Transcript's own figure for this semester (non-credit courses left out), when it has it.
      const tSem = transcript && transcript.now;
      const tNow = tSem ? tSem.rows.reduce((a, x) => a + (x.counts && x.grade !== "W" ? x.credits : 0), 0) : NaN;
      // Credits you typed yourself win over the Transcript's figure.
      const typedCr = courses.some((c) => fin(c.state.cr));
      q(".mw-gp-cr").textContent = fin(tNow) && tNow > 0 && !typedCr ? n2(tNow) : unknown ? "–" : n2(allCr);
      if (!refresh.logged && transcript !== null) {
        refresh.logged = true;
        console.info("[FixForFlex] GPA Planner credits:", courses.map((c) => { const k = credits(c); return `${c.key} ${k.cr} (${k.from})`; }).join(", "), "| Transcript this semester:", tNow);
      }
      q(".mw-gp-cr-n").textContent = "\u00a0";

      // Current CGPA and credits so far: the Transcript's, unless you typed your own.
      const nowIn = q(".mw-gp-now"), crIn = q(".mw-gp-pastcr"), src = q(".mw-gp-now-src"), cgEl = q(".mw-gp-cgpa"), cgN = q(".mw-gp-cgpa-n");
      const my = saved()._now || {};
      const tCg = transcriptCgpa(), tCr = transcriptCredits();
      nowIn.placeholder = fin(tCg) ? tCg.toFixed(2) : "–";
      crIn.placeholder = fin(tCr) ? n2(tCr) : "–";
      if (document.activeElement !== nowIn) nowIn.value = fin(toNum(my.cgpa)) ? my.cgpa : "";
      if (document.activeElement !== crIn) crIn.value = fin(toNum(my.cr)) ? my.cr : "";
      nowIn.classList.toggle("mw-wi-edited", fin(toNum(my.cgpa)));
      crIn.classList.toggle("mw-wi-edited", fin(toNum(my.cr)));
      const typedNow = fin(toNum(my.cgpa)) || fin(toNum(my.cr));
      src.textContent = "\u00a0";
      const cur = fin(toNum(my.cgpa)) ? +my.cgpa : tCg;
      const pastCr = fin(toNum(my.cr)) ? +my.cr : tCr;
      let cg = NaN;
      if (missing) cg = NaN;
      else if (cr && !typedNow && transcript && transcript.past.length) {
        // Course by course, so a retake replaces its old grade.
        const all = pastCourses();
        now.forEach((x) => all.set(x.key, { credits: x.credits, qp: x.qp }));
        let tc = 0, tq = 0;
        all.forEach((v) => { tc += v.credits; tq += v.qp; });
        cg = tc ? tq / tc : NaN;
      } else if (cr && fin(cur) && fin(pastCr)) cg = (cur * pastCr + qp) / (pastCr + cr);
      else if (cr && transcript && !transcript.past.length && !typedNow) cg = sgpa; // first semester
      cgEl.textContent = f2(cg);
      cgN.className = "mw-n mw-gp-cgpa-n";
      if (fin(cg) && fin(cur)) {
        const d = Math.round((cg - cur) * 100) / 100;
        if (Math.abs(d) >= 0.01) cgN.classList.add(d > 0 ? "mw-up" : "mw-down");
        cgN.textContent = !d ? "\u00a0" : `${d > 0 ? "+" : "\u2212"}${Math.abs(d).toFixed(2)}`;
      } else cgN.textContent = "\u00a0";
    }
    const nowInput = (sel, field) => sum.querySelector(sel).addEventListener("input", (e) => {
      const v = e.target.value.trim() === "" ? null : Math.max(0, num(e.target.value));
      const my = (saved()._now = saved()._now || {});
      my[field] = fin(v) ? v : null;
      save(); refresh();
    });
    nowInput(".mw-gp-now", "cgpa");
    nowInput(".mw-gp-pastcr", "cr");
    pane._mwRefresh = () => { cards.forEach((card) => card.redraw()); refresh(); };
    // A fresh Transcript arrived (first read, or the saved copy refreshed): use it.
    document.addEventListener("ffx-transcript", () => { readTranscript().then(() => pane._mwRefresh()); });

    reset.addEventListener("click", () => {
      delete store[semId]; save();
      courses.forEach((c) => {
        c.state = { cr: NaN, vals: {}, add: NaN, mul: NaN, quiz: {}, extra: !c.raw && c.listed < 99.95 ? [{ name: "Final", exp: NaN, w: +(100 - c.listed).toFixed(2) }] : [] };
      });
      pane._mwRefresh();
    });
    refresh();
  }

  // One course: a card like the Marks sections. Header: code, name, expected % and grade. Body: the sections.
  function courseCard(c, changed) {
    const root = el("div", "card mw-gp-card");
    const header = el("div", "card-header");
    const btn = el("button", "btn btn-link collapsed");
    btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    const nameEl = el("span", "mw-sec-name");
    nameEl.append(el("span", "mw-gp-code", c.code), el("span", "mw-gp-cname", c.name));
    const sumEl = el("span", "mw-sum");
    btn.append(nameEl, sumEl);
    header.appendChild(btn);
    const body = el("div", "mw-gp-body mw-closed");
    root.append(header, body);
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(open));
      btn.classList.toggle("collapsed", !open);
      M.slide(body, open);
    });

    const s = c.state;
    const numIn = (label, value, placeholder) => {
      const i = el("input", "mw-wi-input");
      i.type = "number"; i.step = "any"; i.min = "0";
      i.setAttribute("aria-label", label);
      i.placeholder = placeholder || "–";
      i.value = fin(value) ? n2(value) : "";
      return i;
    };
    const val = (i) => (i.value.trim() === "" ? NaN : Math.max(0, num(i.value)));
    const after = () => { keep(c); changed(); };
    let totalEl = null, crIn = null, crNote = null;

    const row = (cls) => { const r = el("div", "mw-gp-row" + (cls ? " " + cls : "")); body.appendChild(r); return r; };
    const right = (r) => { const d = el("div", "mw-gp-val"); r.appendChild(d); return d; };

    // One section: obtained / total, filled in from FLEX until you type your own.
    const secInputs = [];
    function sectionRow(x) {
      const r = row(x.quiz ? "mw-gp-quizrow" : "");
      const nameBox = el("div", "mw-gp-name");
      r.appendChild(nameBox);
      const v = right(r);
      const hint = el("span", "mw-gp-hint mw-gp-part");
      const i = numIn(`Marks for ${x.name}`, NaN);
      i.max = String(x.total);
      const show = () => {
        const k = current(c, x), own = fin(s.vals[x.key]);
        if (document.activeElement !== i) i.value = own ? n2(s.vals[x.key]) : k.filled > 0 ? n2(k.real) : "";
        i.classList.toggle("mw-wi-edited", own);
        i.classList.toggle("mw-wi-over", own && s.vals[x.key] > x.total + 1e-9);
        // Partly graded: say how much of it the marks are out of.
        const left = x.total - k.filled;
        hint.textContent = !own && k.filled > 0 && left > 0.004 ? `${+left.toFixed(1)} pending` : "";
        hint.title = hint.textContent ? `${+left.toFixed(1)} of ${n2(x.total)} not graded yet` : "";
        i.title = own ? "Your own total for this section" : k.filled > 0 ? "From FLEX: type over it to try another total" : "Not graded yet: type what you expect";
      };
      i.addEventListener("input", () => {
        const val0 = val(i), k = current(c, x);
        // Blank, or the same as FLEX's: back to FLEX's numbers.
        if (!fin(val0) || (k.filled >= x.total - 0.004 && Math.abs(val0 - k.real) < 0.005)) delete s.vals[x.key]; else s.vals[x.key] = val0;
        after();
      });
      v.append(hint, i, el("span", "mw-of mw-gp-of", `/ ${n2(x.total)}`), el("span", "mw-gp-xsp"));
      secInputs.push(show);
      if (!x.quiz) { nameBox.textContent = x.name; show(); return; }

      // Quiz: an arrow that opens each quiz, the name, and a best-of dropdown.
      const q = quizState(c, x);
      const arrow = el("button", "mw-gp-arrow");
      arrow.type = "button";
      arrow.setAttribute("aria-label", `Show each ${x.name.toLowerCase()}`);
      arrow.title = "Show each one and change its marks";
      ffxSetHTML(arrow, '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2l4 4-4 4" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>');
      const sel = el("select", "mw-bo-sel mw-gp-bo");
      sel.setAttribute("aria-label", "How many quizzes count");
      const opt = (val1, t) => { const o = el("option", "", t); o.value = String(val1); sel.appendChild(o); };
      opt(0, "No Best Of");
      for (let k = 1; k < x.quiz.rows.length; k++) opt(k, `Best ${k} of ${x.quiz.rows.length}`);
      sel.value = String(q.n || 0);
      nameBox.append(arrow, el("span", "", x.name));
      v.prepend(sel);
      const list = el("div", "mw-gp-quizzes" + (c.openQuiz && c.openQuiz[x.key] ? "" : " mw-closed"));
      arrow.setAttribute("aria-expanded", String(!list.classList.contains("mw-closed")));
      body.appendChild(list);
      const qShows = [];
      x.quiz.rows.forEach((qr, idx) => {
        const line = el("div", "mw-gp-row mw-gp-qrow");
        const nm = el("div", "mw-gp-name", qr.name);
        const tag = el("span", "mw-bo-tag", "Dropped");
        nm.appendChild(tag);
        const qv = el("div", "mw-gp-val");
        const qi = numIn(`Marks for ${qr.name}`, NaN);
        qi.max = String(qr.t);
        qi.placeholder = qr.absent ? "Abs" : "-";
        const qShow = () => {
          const e = q.edits[idx], k = current(c, x);
          if (document.activeElement !== qi) qi.value = fin(e) ? n2(e) : qr.graded && !qr.absent ? n2(qr.o) : "";
          qi.classList.toggle("mw-wi-edited", fin(e));
          qi.classList.toggle("mw-wi-over", fin(e) && e > qr.t + 1e-9);
          const dropped = k.dropped.has(idx);
          line.classList.toggle("mw-gp-dropped", dropped);
          tag.classList.toggle("mw-hide", !dropped);
        };
        qi.addEventListener("input", () => {
          const e = val(qi);
          if (!fin(e) || (qr.graded && !qr.absent && Math.abs(e - qr.o) < 0.005)) delete q.edits[idx]; else q.edits[idx] = e;
          delete s.vals[x.key]; // the section follows its quizzes again
          after();
        });
        qv.append(qi, el("span", "mw-of mw-gp-of", `/ ${n2(qr.t)}`), el("span", "mw-gp-xsp"));
        line.append(nm, qv);
        list.appendChild(line);
        qShows.push(qShow);
      });
      secInputs.push(() => qShows.forEach((f) => f()));
      arrow.addEventListener("click", () => {
        const open = list.classList.contains("mw-closed");
        c.openQuiz = c.openQuiz || {};
        c.openQuiz[x.key] = open;
        arrow.setAttribute("aria-expanded", String(open));
        M.slide(list, open);
      });
      sel.addEventListener("change", () => { q.n = +sel.value || 0; delete s.vals[x.key]; after(); });
      show();
      qShows.forEach((f) => f());
    }

    function redraw() {
      body.textContent = "";
      secInputs.length = 0;
      if (c.raw) {
        const note = row("mw-gp-note");
        note.textContent = "Weightages aren't set on FLEX for this course yet, so type the total you expect out of 100.";
        const r = row();
        r.appendChild(el("div", "mw-gp-name", "Expected total"));
        const v = right(r);
        const i = numIn(`Expected total for ${c.code}`, s.vals.total);
        i.addEventListener("input", () => { s.vals.total = val(i); i.classList.toggle("mw-wi-edited", fin(s.vals.total)); after(); });
        i.classList.toggle("mw-wi-edited", fin(s.vals.total));
        v.append(i, el("span", "mw-of mw-gp-of", "/ 100"), el("span", "mw-gp-xsp"));
      }
      c.secs.forEach((x) => sectionRow(x));
      if (!c.raw) {
        s.extra.forEach((p, idx) => {
          const r = row("mw-gp-extra");
          const name = el("input", "mw-gp-xname");
          name.type = "text"; name.placeholder = "Final, Project..."; name.value = p.name;
          name.setAttribute("aria-label", "Name");
          name.addEventListener("input", () => { p.name = name.value; keep(c); });
          r.appendChild(name);
          const v = right(r);
          const ei = numIn("Expected marks", p.exp), wi = numIn("Weightage", p.w, "weight");
          ei.title = "The marks you expect"; wi.title = "Weightage: how many of the 100 marks this is worth";
          wi.classList.add("mw-gp-w");
          const paint = () => {
            ei.classList.toggle("mw-wi-edited", fin(p.exp));
            ei.classList.toggle("mw-wi-over", fin(p.exp) && fin(p.w) && p.exp > p.w + 1e-9);
          };
          ei.addEventListener("input", () => { p.exp = val(ei); paint(); after(); });
          wi.addEventListener("input", () => { p.w = val(wi); paint(); after(); });
          paint();
          const x = el("button", "mw-plan-x", "×");
          x.type = "button"; x.title = "Remove"; x.setAttribute("aria-label", "Remove");
          x.addEventListener("click", () => { s.extra.splice(idx, 1); redraw(); after(); });
          const of = el("span", "mw-of mw-gp-of mw-gp-ofw", "/ ");
          of.appendChild(wi);
          v.append(ei, of, x);
        });
        const plus = el("button", "mw-plan-plus mw-gp-plus");
        plus.type = "button";
        ffxSetHTML(plus, '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v14M1 8h14" stroke="currentColor" stroke-width="1.6" fill="none"/></svg><span>Add</span>');
        plus.addEventListener("click", () => {
          const used = calc(c).totalW;
          s.extra.push({ name: "", exp: NaN, w: used < 99.995 ? +(100 - used).toFixed(2) : NaN });
          redraw(); after();
          const names = body.querySelectorAll(".mw-gp-xname");
          if (names.length) names[names.length - 1].focus();
        });
        body.appendChild(plus);
      }

      // Footer: credits, scaling, and how much of the 100 is planned.
      const foot = el("div", "mw-gp-foot");
      const crBox = el("label", "mw-gp-field");
      crBox.appendChild(el("span", "mw-gp-label", "Credits"));
      crIn = numIn(`Credit hours for ${c.code}`, s.cr);
      crIn.classList.add("mw-gp-small");
      crIn.addEventListener("input", () => { s.cr = val(crIn); after(); });
      crNote = el("span", "mw-gp-hint");
      crBox.append(crIn, crNote);

      const sc = el("div", "mw-gp-field");
      sc.appendChild(el("span", "mw-gp-label", "Scaling"));
      const addIn = numIn("Additive scaling: marks added", s.add, "+0");
      const mulIn = numIn("Multiplicative scaling: multiply by", s.mul, "×1");
      addIn.classList.add("mw-gp-small"); mulIn.classList.add("mw-gp-small");
      addIn.min = ""; addIn.title = "Additive: marks added to your total (out of 100)";
      mulIn.title = "Multiplicative: your total multiplied by a factor";
      // One kind of scaling at a time: typing in one clears the other.
      addIn.addEventListener("input", () => { s.add = addIn.value.trim() === "" ? NaN : num(addIn.value); if (fin(s.add)) { s.mul = NaN; mulIn.value = ""; } after(); });
      mulIn.addEventListener("input", () => { s.mul = val(mulIn); if (fin(s.mul)) { s.add = NaN; addIn.value = ""; } after(); });
      sc.append(addIn, mulIn);

      totalEl = el("div", "mw-gp-total");
      foot.append(crBox, sc, totalEl);
      body.appendChild(foot);
      update();
    }

    function update() {
      const r = calc(c);
      secInputs.forEach((f) => f());
      const k = credits(c);
      sumEl.textContent = "";
      if (!r.grade || (!r.typed && !hasMarks(c))) {
        sumEl.append(el("span", "mw-of mw-gp-empty", "Not planned yet"));
      } else {
        const g = el("span", "mw-grade mw-gp-grade" + (r.predicted ? " mw-gp-grade-pred" : ""), r.grade);
        g.title = r.predicted ? `Predicted: what you'd get scoring ${r.base.toFixed(1)}% on everything still to come (FAST absolute scale)` : "FAST absolute scale";
        sumEl.append(el("span", "mw-gp-pct", `${r.pct.toFixed(1)}%`), g);
      }
      if (crIn) {
        crIn.placeholder = k.from === "you" || !fin(k.cr) ? "–" : n2(k.cr);
        crNote.textContent = "";
      }
      if (totalEl) {
        const over = r.totalW > 100.05;
        totalEl.className = "mw-gp-total" + (over ? " mw-down" : "");
        totalEl.textContent = c.raw ? "" : `Weightage ${n2(r.totalW)} / 100`;
        totalEl.title = over ? "The weightages add up to more than 100" : r.totalW < 99.95 ? "Add what's still to come so it reaches 100" : "";
      }
      return r;
    }

    redraw();
    return { root, update, redraw };
  }

  const go = () => { try { build(); } catch (e) { console.warn("[FixForFlex] GPA Planner", e); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
  else go();
})();
