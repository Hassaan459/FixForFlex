// Marks Watcher: fixes the totals on the FLEX StudentMarks page, inside FLEX's own sections.
//  - Categories with a Best Of picker are calculated from the assessment rows.
//  - The grand total includes the recalculated categories and FLEX's course min/max when available.
(() => {
  "use strict";

  const num = (s) => {
    const m = String(s == null ? "" : s).replace(/,/g, "").match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : NaN;
  };
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const fmt = (n) => (Number.isFinite(n) ? n.toFixed(2) : "");

  function columnMap(table) {
    const headRow = table.querySelector("thead tr");
    const map = {};
    if (!headRow) return map;
    [...headRow.children].forEach((th, i) => {
      const h = txt(th).toLowerCase();
      if (map.weight == null && /weight/.test(h)) map.weight = i;
      else if (map.obtained == null && /obtain/.test(h)) map.obtained = i;
      else if (map.total == null && /^total/.test(h)) map.total = i;
      else if (map.avg == null && /average/.test(h)) map.avg = i;
    });
    return map;
  }

  // Works out one category table and corrects its Total row in place.
  function fixCategory(table) {
    const col = columnMap(table);
    if (col.obtained == null || col.total == null || col.weight == null) return null;
    const r = { weight: 0, earned: 0, classEarned: 0, classWeight: 0, gradedWeight: 0, rawObt: 0, rawOut: 0, rawClass: 0, rawClassOut: 0, pendingW: 0, table };

    const ws = [];
    table.querySelectorAll("tr.calculationrow").forEach((tr) => {
      const cells = tr.children;
      const w = num(txt(cells[col.weight]));
      const o = num(txt(cells[col.obtained]));
      const t = num(txt(cells[col.total]));
      const a = col.avg != null ? num(txt(cells[col.avg])) : NaN;
      if (Number.isFinite(w)) { r.weight += w; ws.push(w); }
      if (!(Number.isFinite(t) && t > 0)) return;
      // Class average: every item the class has an average for (not blank, "-" or 0),
      // whether or not you have a mark on it yet.
      const hasAvg = Number.isFinite(a) && a > 0;
      if (hasAvg && Number.isFinite(w)) { r.classEarned += (a / t) * w; r.classWeight += w; }
      // "-" stays exactly as FLEX shows it: not graded, not relabelled.
      if (!Number.isFinite(o)) { if (Number.isFinite(w)) r.pendingW += w; return; } // not graded yet
      r.rawObt += o; r.rawOut += t;
      if (hasAvg) { r.rawClass += a; r.rawClassOut += t; }
      if (!Number.isFinite(w)) return;
      r.gradedWeight += w;
      r.earned += (o / t) * w;
    });

    r.rowWeight = r.weight; // the rows' weights added up (FLEX's Total row can differ, e.g. "best of N")
    // Teacher hasn't set weightages yet (all 0): fall back to raw marks.
    r.unweighted = r.weight === 0 && r.rawOut > 0;
    const foot = table.querySelector('tr[class^="totalColumn_"]');
    const cell = (sel) => (foot ? foot.querySelector(sel) : null);
    let flexW = num(txt(cell(".totalColweightage")));
    // FLEX's Total weightage can disagree with the rows' own weightages (3 x 3.33 shown as 9). Unless it is a
    // real "best of N" (equal rows, Total a whole number of them), the rows' weightages added up are the truth.
    if (foot && flexW > 0 && !r.unweighted && ws.length) {
      const sum = ws.reduce((a, b) => a + b, 0), wq = ws[0];
      const equal = wq > 0 && ws.every((x) => Math.abs(x - wq) <= 0.011);
      const nq = equal ? flexW / wq : NaN;
      const bestOf = equal && Math.abs(nq - Math.round(nq)) < 0.1 && Math.round(nq) < ws.length;
      if (!bestOf && Math.abs(flexW - sum) > Math.max(0.05, sum * 0.005)) {
        flexW = Math.abs(sum - Math.round(sum)) < 0.06 && sum > 0.5 ? Math.round(sum) : +sum.toFixed(2);
        const c = cell(".totalColweightage");
        if (c) { c.textContent = String(flexW); foot.title = "FLEX's own Total weightage didn't match the rows, so this adds up the rows' weightages"; }
      }
    }
    const flexO = num(txt(cell(".totalColObtMarks")));
    if (foot && r.unweighted) {
      const set = (sel, v) => { const c = cell(sel); if (c) c.textContent = v; };
      set(".totalColweightage", "Not set");
      set(".totalColObtMarks", `${+r.rawObt.toFixed(2)} / ${+r.rawOut.toFixed(2)}`);
      if (r.rawClassOut) set(".totalColAverageMarks", fmt(r.rawClass));
      foot.classList.add("mw-total-row");
    } else if (foot && flexOk(flexW, flexO, r)) {
      // FLEX's own Total row is the truth: it knows about "best of N" (dropped quizzes etc.),
      // which adding up the rows can't. Show its numbers exactly and use them everywhere.
      r.weight = flexW;
      r.earned = Number.isFinite(flexO) ? flexO : 0;
      r.gradedWeight = Number.isFinite(flexO) ? flexW : 0;
      // Class average: FLEX's Total row doesn't give one, so use the average share of marks the class
      // got on the rows that have one, applied to the weight of those rows only (not items still to
      // come), capped at FLEX's section weight for "best of N" sections. For those it averages every
      // assessment, which is the closest we can get from the per-row averages.
      const classFrac = r.classWeight ? r.classEarned / r.classWeight : NaN;
      // Rows' weights are often rounded (15 x 1.66 = 24.9 for 25), so within 1% counts as the full weight.
      const classW = r.classWeight >= flexW * 0.99 ? flexW : r.classWeight;
      if (Number.isFinite(classFrac) && classW > 0) { r.classEarned = classFrac * classW; r.classWeight = classW; }
      else { r.classEarned = 0; r.classWeight = 0; }
      r.fromFlex = true;
      foot.classList.add("mw-total-row");
      addTotals(table, foot, col, r);
    } else if (foot && !r.unweighted && r.gradedWeight > 0) {
      // FLEX's Total row is there but can't be right: weightage blank or 0 (teacher hasn't set it yet) while the
      // rows have weightages, or more marks than weightage. Add up the rows instead, and show that in the row.
      const set = (sel, v) => { const c = cell(sel); if (c) c.textContent = v; };
      set(".totalColweightage", String(+r.gradedWeight.toFixed(2)));
      set(".totalColObtMarks", String(+r.earned.toFixed(2)));
      foot.classList.add("mw-total-row");
      foot.title = "FLEX's own Total was blank, 0 or more than the weightage, so this adds up the rows";
    } else if (!foot && !r.unweighted && r.rawOut && isRawSection(table)) {
      // FLEX gives this section no Total row (e.g. a single Sessional): add one in the same layout.
      const n = table.querySelectorAll("thead tr > *").length;
      const row = document.createElement("tr");
      row.className = "mw-total-row mw-own-total";
      for (let i = 0; i < n; i++) row.appendChild(document.createElement("td"));
      row.children[0].textContent = "Total";
      if (row.children[col.weight]) row.children[col.weight].textContent = String(+r.gradedWeight.toFixed(2));
      if (row.children[col.obtained]) row.children[col.obtained].textContent = String(+r.earned.toFixed(4));
      (table.querySelector("tbody") || table).appendChild(row);
      addTotals(table, row, col, r);
    }
    const coll = table.closest(".collapse");
    const btn = coll && document.querySelector(`[data-target="#${CSS.escape(coll.id)}"]`);
    tidyTable(table, btn ? txt(btn) : "");
    return r;
  }

  // Can FLEX's Total row be believed? Only with a weightage above 0, and obtained marks that are a number no
  // bigger than the weightage (or than the rows' own total, for bonus marks). Obtained blank while the rows have
  // marks is FLEX not having filled it in. Anything else: the rows are added up instead.
  function flexOk(flexW, flexO, r) {
    if (!(flexW > 0)) return false;
    if (!Number.isFinite(flexO)) return !(r.gradedWeight > 0);
    return flexO >= 0 && flexO <= Math.max(flexW, r.earned) * 1.01 + 0.01;
  }

  // In FLEX's Total row: the class average in absolutes.
  function addTotals(table, foot, col, r) {
    // FLEX's Total row can merge cells (colspan), so find the cell under each column by position.
    const byCol = [];
    let i = 0;
    for (const td of foot.children) {
      const span = Math.max(1, td.colSpan || 1);
      if (span === 1) byCol[i] = td;
      i += span;
    }
    const at = (idx) => (idx != null ? byCol[idx] || null : null);
    const empty = (c) => c && !Number.isFinite(num(txt(c)));
    const avgCell = at(col.avg);
    if (empty(avgCell) && r.classWeight) avgCell.textContent = fmt(r.classEarned);
    // Project, Sessional and Final: the marks added up too, e.g. "5.56 (207) · 400 · 6.39 (266.6)".
    if (!r.rawOut || !isRawSection(table)) return;
    const n = (v) => String(+v.toFixed(2));
    const raw = (c, v) => { if (c && !c.querySelector(".mw-raw")) ffxInsertHTML(c, "beforeend", ` <span class="mw-raw">(${n(v)})</span>`); };
    raw(at(col.obtained), r.rawObt);
    const outCell = at(col.total);
    if (empty(outCell)) outCell.textContent = n(r.rawOut);
    if (r.rawClassOut === r.rawOut) raw(avgCell, r.rawClass);
  }
  function isRawSection(table) {
    const coll = table.closest(".collapse");
    const btn = coll && document.querySelector(`[data-target="#${CSS.escape(coll.id)}"]`);
    return RAW_SECTIONS.test(`${btn ? txt(btn) : ""} ${coll ? coll.id : ""}`);
  }

  const SHORT = [
    [/#\s*$/, "Item"], [/^weight/i, "Weight"], [/^obtain/i, "Obtained"], [/^total marks/i, "Out of"],
    [/^average/i, "Class avg"], [/^standard dev/i, "Std dev"], [/^minimum/i, "Min"], [/^maximum/i, "Max"],
  ];
  // Shorter headers, and hide columns that have no data at all (e.g. an empty Std Dev column).
  function tidyTable(table, catName) {
    const head = table.querySelector("thead tr");
    if (!head) return;
    const col = columnMap(table);
    const singular = (catName || "").replace(/s$/i, "");
    table.querySelectorAll("tr.calculationrow").forEach((tr) => {
      const first = tr.children[0];
      const n = txt(first);
      if (singular && /^\d+$/.test(n)) first.textContent = `${singular} ${n}`;
      if (col.obtained != null && tr.children[col.obtained]) tr.children[col.obtained].classList.add("mw-obt-cell");
    });
    const ths = [...head.children];
    ths.forEach((th) => { const t = txt(th); for (const [re, v] of SHORT) if (re.test(t)) { th.textContent = v; break; } });
    const rows = [...table.querySelectorAll("tr.calculationrow")];
    ths.forEach((th, i) => {
      if (i === 0 || !rows.length) return;
      const empty = rows.every((r) => !txt(r.children[i]));
      if (!empty) return;
      table.querySelectorAll("tr").forEach((r) => r.children[i] && r.children[i].classList.add("mw-hide"));
    });
  }

  // Puts the category total in its header, so it's readable without opening the section.
  function addSummary(table, r) {
    const collapse = table.closest(".collapse");
    const btn = collapse && document.querySelector(`[data-target="#${CSS.escape(collapse.id)}"]`);
    if (!btn || btn.querySelector(".mw-sum")) return;
    const name = txt(btn);
    btn.textContent = "";
    ffxInsertHTML(btn, "beforeend", `<span class="mw-sec-name"></span><span class="mw-sum">${sumInner(r)}</span>`);
    btn.querySelector(".mw-sec-name").textContent = name;
    const frac = r.unweighted ? (r.rawOut ? r.rawObt / r.rawOut : NaN) : (r.gradedWeight ? r.earned / r.gradedWeight : NaN);
    addPct(btn, frac);
  }
  const RAW_SECTIONS = /project|sessional|mid|final/i;

  // A plain percentage after the total; low scores get a warning tint.
  function addPct(btn, frac) {
    if (!Number.isFinite(frac)) return;
    const pct = Math.round(frac * 100);
    const sum = btn.querySelector(".mw-sum");
    if (!sum || sum.querySelector(".mw-pct")) return;
    ffxInsertHTML(sum, "beforeend", `<span class="mw-pct${pct < 50 ? " mw-pct-low" : ""}">${pct}%</span>`);
  }

  // ---- Best of N ----
  // Sections like Quiz or Assignment get a "Best of" picker inside them: choose how many count, and your
  // worst marks drop out. When filtering to fewer than all items, each kept item has equal weight.
  // Messy rows are handled:
  //  - a row with no "Out of" is an empty placeholder: ignored (and not offered as a quiz).
  //  - a row with weightage 0 or none (FLEX adds Quiz 7-9 at 0 later) still counts as a quiz.
  //  - "-" or a blank mark isn't graded yet: never counted, never dropped. When the class has an average
  //    but you have no mark (absent, or not entered yet) it's labelled, still not counted.
  //  - "Absent" (or "A") typed as the mark counts as 0, so it's the first to drop.
  //  - N bigger than what's marked so far: nothing drops yet, the rest is still to come.
  // "No Best Of" includes every assessment. Older saved full-count selections use the same rule.
  // Saved per semester, course and section.
  const BO_KEY = "mwBestOf";
  const ABSENT = /^(a|abs|absent)$/i;
  const boLoad = () => { try { return JSON.parse(localStorage.getItem(BO_KEY) || "{}") || {}; } catch (_) { return {}; } };
  const boSave = (key, n) => {
    const all = boLoad();
    all[key] = n; // 0 too: "No Best Of" picked on purpose stays picked
    try { localStorage.setItem(BO_KEY, JSON.stringify(all)); } catch (_) {}
  };
  const BO_FIELDS = ["weight", "earned", "gradedWeight", "classEarned", "classWeight", "rawObt", "rawOut", "rawClass", "rawClassOut", "rowWeight", "pendingW"];
  const boSelection = (n, length) => Number.isInteger(n) && n > 0 && n < length ? n : 0;

  // Reads the rows. Kept apart from the DOM work so it can be tested on its own.
  // Column positions. The headers may already be shortened by tidyTable ("Out of", "Class avg").
  function boCols(table) {
    const map = {};
    const head = table.querySelector("thead tr");
    if (head) [...head.children].forEach((th, i) => {
      const h = txt(th).toLowerCase();
      if (map.weight == null && /weight/.test(h)) map.weight = i;
      else if (map.obtained == null && /obtain/.test(h)) map.obtained = i;
      else if (map.total == null && /^(total|out of)/.test(h)) map.total = i;
      else if (map.avg == null && /average|class avg/.test(h)) map.avg = i;
    });
    return map;
  }
  function boRows(table) {
    const col = boCols(table);
    if (col.obtained == null || col.total == null) return [];
    const out = [];
    table.querySelectorAll("tr.calculationrow").forEach((tr, i) => {
      const c = tr.children;
      const t = num(txt(c[col.total]));
      if (!(Number.isFinite(t) && t > 0)) return; // empty placeholder row
      const oText = txt(c[col.obtained]);
      let o = num(oText);
      const absent = !Number.isFinite(o) && ABSENT.test(oText);
      if (absent) o = 0;
      const w = col.weight != null ? num(txt(c[col.weight])) : NaN;
      const a = col.avg != null ? num(txt(c[col.avg])) : NaN;
      out.push({ tr, i, name: txt(c[0]).replace(/\s+$/, "") || `Item ${i + 1}`, t, o, w: Number.isFinite(w) ? w : 0, a, graded: Number.isFinite(o), absent });
    });
    return out;
  }

  function boCompute(rows, selection, sectionW) {
    const n = boSelection(selection, rows.length) || rows.length;
    const all = n === rows.length;
    const ranked = (field) => rows.filter((x) => Number.isFinite(x[field]))
      .sort((a, b) => b[field] / b.t - a[field] / a.t || a.i - b.i);
    const marks = ranked("o");
    const counted = marks.slice(0, n), dropped = marks.slice(n);
    // When every item counts, preserve configured relative weights if each item has one.
    // FLEX can give later quizzes zero weight. Split the section evenly to include those quizzes.
    const rowWeight = all && rows.every((x) => x.w > 0) ? rows.reduce((s, x) => s + x.w, 0) : 0;
    const per = sectionW / n;
    const weightFor = (x) => rowWeight ? sectionW * x.w / rowWeight : per;
    const res = {
      counted, dropped, weightFor,
      weight: sectionW, gradedWeight: counted.reduce((s, x) => s + weightFor(x), 0),
      earned: counted.reduce((s, x) => s + (x.o / x.t) * weightFor(x), 0),
      rawObt: counted.reduce((s, x) => s + x.o, 0), rawOut: counted.reduce((s, x) => s + x.t, 0),
      rawClass: 0, rawClassOut: 0, classEarned: 0, classWeight: 0,
    };
    // For the GPA Planner: the section's full weight, and what's still to come (N not reached yet).
    res.rowWeight = sectionW; res.pendingW = Math.max(0, sectionW - res.gradedWeight);
    // FLEX exposes per-assessment averages. Rank those independently of the student's marks.
    ranked("a").slice(0, n).forEach((x) => {
      const w = weightFor(x);
      res.rawClass += x.a;
      res.rawClassOut += x.t;
      res.classEarned += (x.a / x.t) * w;
      res.classWeight += w;
    });
    return res;
  }

  function sumInner(r) {
    return r.unweighted
      ? (r.rawOut ? `<b>${+r.rawObt.toFixed(2)}</b><span class="mw-of"> / ${+r.rawOut.toFixed(2)} marks</span>` : `<span class="mw-of">Not graded yet</span>`)
      : r.gradedWeight ? `<b>${fmt(r.earned)}</b><span class="mw-of"> / ${fmt(r.gradedWeight)}</span>` : `<span class="mw-of">Not graded yet</span>`;
  }

  // The dropdown sits above the section's table; dropped rows get a "Dropped" tag. Each row's obtained marks
  // become a box while best-of is on or the Grade Planner is open, for trying out marks.
  function setupBestOf(pane, r, onChange) {
    if (isRawSection(r.table)) return; // Mid, Final, Project, Sessional: one-offs, nothing to drop
    const table = r.table;
    const rows = boRows(table);
    if (rows.length < 2) return;
    const coll = table.closest(".collapse");
    const btn = coll && document.querySelector(`[data-target="#${CSS.escape(coll.id)}"]`);
    const secName = btn ? txt(btn.querySelector(".mw-sec-name") || btn) : "";
    const sem = new URLSearchParams(location.search).get("semid") || (document.getElementById("SemId") || {}).value || "";
    const key = `${sem}|${pane.id}|${secName || (coll && coll.id) || ""}`;
    const noun = /quiz/i.test(secName) ? ["quiz", "quizzes"] : /assign/i.test(secName) ? ["assignment", "assignments"] : ["item", "items"];

    // Section weightage (e.g. 10 for Quizzes), which best N splits evenly over only the N kept: FLEX's Total row
    // when it has one (the rows' own weightages can add up to more, or leave later quizzes at 0), otherwise the
    // rows' weightages added up.
    const posW = rows.reduce((s, x) => s + x.w, 0);
    const flexTotal = r.fromFlex && r.weight > 0 ? r.weight : 0;
    // FLEX's Total can also be just the marked rows so far (some still to come): then the rows' total is the
    // section's weightage.
    const gradedRowsW = rows.reduce((s, x) => s + (x.graded ? x.w : 0), 0);
    const pendingRowsW = posW - gradedRowsW;
    const totalIsMarkedOnly = flexTotal > 0 && pendingRowsW > 0.01 && Math.abs(flexTotal - gradedRowsW) <= Math.max(0.05, gradedRowsW * 0.01);
    let sectionW = totalIsMarkedOnly ? posW : flexTotal || posW;
    r.unweighted = sectionW === 0;
    if (Math.abs(sectionW - Math.round(sectionW)) < 0.06 && sectionW > 0.5) sectionW = Math.round(sectionW); // 6 x 1.66 = 9.96 is a 10
    // For the GPA Planner: the rows as FLEX has them, before anything here changes them.
    r.bo = { rows: rows.map(({ name, o, t, w, a, graded, absent }, i) => ({ name, o, t, w, a, graded, absent, i })), sectionW, n: 0 };

    const col = boCols(table);
    let foot = table.querySelector(".mw-total-row, tr[class^='totalColumn_']");
    if (!foot) {
      foot = (table.tBodies[0] || table.createTBody()).insertRow();
      foot.classList.add("mw-own-total");
      [...table.tHead.rows[0].cells].forEach(() => foot.insertCell());
      foot.cells[0].textContent = "Total";
    }
    foot.classList.add("mw-total-row");
    const columns = {};
    let index = 0;
    [...foot.cells].forEach((cell) => {
      if (cell.colSpan === 1) columns[index] = cell;
      index += cell.colSpan;
    });
    const cells = {
      w: foot.querySelector(".totalColweightage") || columns[col.weight],
      o: foot.querySelector(".totalColObtMarks") || columns[col.obtained],
      a: foot.querySelector(".totalColAverageMarks") || columns[col.avg],
    };

    const bar = document.createElement("div");
    bar.className = "mw-bo";
    const sel = document.createElement("select");
    sel.className = "mw-bo-sel";
    sel.setAttribute("aria-label", `How many ${noun[1]} count`);
    const opt = (v, t) => { const o = document.createElement("option"); o.value = String(v); o.textContent = t; sel.appendChild(o); };
    opt(0, "No Best Of");
    for (let i = 1; i < rows.length; i++) opt(i, `Best ${i} of ${rows.length}`);
    bar.append(sel);
    // In the section's header, just left of its total (or of the Grade Planner's box while that's open).
    // It sits on top of the header rather than inside its button, so using it doesn't open or close the section.
    const header = table.closest(".card")?.querySelector(".card-header");
    if (header) {
      bar.classList.add("mw-bo-head");
      header.appendChild(bar);
      const place = () => {
        // While the section is open its marks fade out of the header and only the percentage stays,
        // so the control moves up beside the percentage (marks.css glides it there).
        const btn = header.querySelector(".btn-link");
        const open = btn && !btn.classList.contains("collapsed");
        const pct = open && !header.querySelector(".mw-wi-cat") && header.querySelector(".mw-sum .mw-pct");
        const anchor = header.querySelector(".mw-wi-cat") || pct || header.querySelector(".mw-sum");
        if (!anchor || !header.getClientRects().length) return;
        // The percentage is right-aligned in a fixed-width box: measure its text, not the box
        let left = anchor.getBoundingClientRect().left;
        if (pct && pct.firstChild) { const r = document.createRange(); r.selectNodeContents(pct); left = r.getBoundingClientRect().left; }
        const h = header.getBoundingClientRect();
        // Opening: wait for the marks to fade before moving in. Closing: move first (marks.css delays the marks).
        bar.style.transitionDelay = pct ? "140ms" : "0ms";
        bar.style.right = Math.max(0, h.right - left + (pct ? 16 : 14)) + "px";
      };
      new MutationObserver(() => requestAnimationFrame(place))
        .observe(header, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
      if (window.ResizeObserver) new ResizeObserver(place).observe(header);
      requestAnimationFrame(place);
    } else table.before(bar);

    // Marks you type into a row (row index -> marks). Cleared when the boxes go away.
    const edits = new Map();
    let n = 0, planner = false;
    const editable = () => n > 0 || planner;
    const eff = () => rows.map((x) => {
      if (!edits.has(x.i)) return x;
      const o = edits.get(x.i);
      return { ...x, o, graded: true, absent: false };
    });

    const drawBoxes = () => {
      rows.forEach((x) => {
        const c = col.obtained != null ? x.tr.children[col.obtained] : null;
        if (!c) return;
        if (!editable()) {
          if (c._mwHtml != null) { ffxSetHTML(c, c._mwHtml); c._mwHtml = null; c.classList.remove("mw-bo-edit"); }
          return;
        }
        if (c._mwHtml != null) return; // already a box
        c._mwHtml = c.innerHTML;
        c.classList.add("mw-bo-edit");
        const i = document.createElement("input");
        i.type = "number"; i.step = "any"; i.min = "0"; i.max = String(x.t);
        i.className = "mw-wi-input mw-bo-in";
        i.setAttribute("aria-label", `Marks for ${x.name}`);
        i.placeholder = x.absent ? "Abs" : "-";
        const real = x.graded && !x.absent ? +x.o.toFixed(2) : "";
        i.value = edits.has(x.i) ? edits.get(x.i) : real;
        i.title = x.graded ? `On FLEX: ${x.absent ? "absent" : real}` : "Not marked yet: type what you expect";
        const paint = () => {
          i.classList.toggle("mw-wi-edited", edits.has(x.i));
          i.classList.toggle("mw-wi-over", edits.has(x.i) && edits.get(x.i) > x.t + 1e-9);
        };
        i.addEventListener("input", () => {
          const v = i.value.trim() === "" ? NaN : Math.max(0, num(i.value));
          // Blank, or back to what FLEX has: not an edit any more.
          if (!Number.isFinite(v) || (x.graded && !x.absent && Math.abs(v - x.o) < 0.005)) edits.delete(x.i); else edits.set(x.i, v);
          paint();
          recalc();
          onChange && onChange();
        });
        ["click", "mousedown", "keydown"].forEach((ev) => i.addEventListener(ev, (e) => e.stopPropagation()));
        paint();
        c.textContent = "";
        c.appendChild(i);
      });
    };

    const unpaint = () => rows.forEach((x) => {
      x.tr.classList.remove("mw-bo-drop");
      x.tr.querySelectorAll(".mw-bo-tag").forEach((t) => t.remove());
      const wc = col.weight != null ? x.tr.children[col.weight] : null;
      if (wc && wc._mwWHtml != null) { ffxSetHTML(wc, wc._mwWHtml); wc._mwWHtml = null; wc.removeAttribute("title"); }
    });
    const paintWeights = (res, count) => {
      if (col.weight == null) return;
      const open = count - res.counted.length;
      const kept = new Set(res.counted.map((y) => y.i)), drop = new Set(res.dropped.map((y) => y.i));
      rows.forEach((x) => {
        const wc = x.tr.children[col.weight];
        if (!wc) return;
        if (wc._mwWHtml == null) wc._mwWHtml = wc.innerHTML;
        let w, why;
        if (kept.has(x.i)) { w = res.weightFor(x); why = "Counted"; }
        else if (drop.has(x.i)) { w = 0; why = `Dropped: outside your best ${count}`; }
        else if (open) { w = res.weightFor(x); why = `Pending: worth ${+w.toFixed(2)} once marked`; }
        else { w = 0; why = `Pending: counts if it beats one of your best ${count}`; }
        wc.textContent = String(+w.toFixed(2));
        wc.title = why;
      });
    };
    const setCell = (k, v) => { if (cells[k]) cells[k].textContent = v; };
    const paintSum = () => {
      // Looked up each time: the header button is swapped for a copy once the page is set up.
      const sum = table.closest(".card")?.querySelector(".card-header .mw-sum");
      if (!sum) return;
      ffxSetHTML(sum, sumInner(r));
      const frac = r.unweighted ? (r.rawOut ? r.rawObt / r.rawOut : NaN) : (r.gradedWeight ? r.earned / r.gradedWeight : NaN);
      if (Number.isFinite(frac)) { const pct = Math.round(frac * 100); ffxInsertHTML(sum, "beforeend", `<span class="mw-pct${pct < 50 ? " mw-pct-low" : ""}">${pct}%</span>`); }
    };

    // Works the section out again from the dropdown and the boxes.
    const recalc = () => {
      unpaint();
      bar.classList.toggle("mw-bo-on", !!n);
      const count = n || rows.length;
      const res = boCompute(eff(), n, sectionW);
      BO_FIELDS.forEach((f) => { r[f] = res[f]; });
      sel.title = count === rows.length ? `All ${noun[1]} count` : `Counts the top ${count} by percentage`;
      res.dropped.forEach((x) => {
        x.tr.classList.add("mw-bo-drop");
        const s = document.createElement("span");
        s.className = "mw-bo-tag"; s.textContent = "Dropped";
        x.tr.children[0].appendChild(s);
      });
      if (r.unweighted) {
        setCell("w", "Not set");
        setCell("o", res.rawOut ? `${+res.rawObt.toFixed(2)} / ${+res.rawOut.toFixed(2)}` : "-");
        setCell("a", res.rawClassOut ? fmt(res.rawClass) : "");
      } else {
        setCell("w", String(+sectionW.toFixed(2)));
        setCell("o", res.gradedWeight ? String(+res.earned.toFixed(2)) : "-");
        setCell("a", res.classWeight ? fmt(res.classEarned) : "");
      }
      const open = count - res.counted.length;
      if (cells.o) cells.o.title = open ? `${open} assessments pending` : "";
      if (cells.a) cells.a.title = `Based on the top ${count} available class averages by percentage`;
      if (!r.unweighted) paintWeights(res, count);
      paintSum();
    };

    const apply = (v) => {
      n = boSelection(v, rows.length);
      sel.value = String(n);
      r.bo.n = n;
      if (!editable()) edits.clear();
      drawBoxes();
      recalc();
    };

    sel.addEventListener("change", () => {
      const v = boSelection(+sel.value, rows.length);
      boSave(key, v);
      apply(v);
      onChange && onChange();
    });
    ["click", "mousedown", "keydown"].forEach((ev) => bar.addEventListener(ev, (e) => e.stopPropagation()));
    // The Grade Planner opening or closing (open: boxes in the rows; closed: they go unless best-of is on).
    r.boHooks = {
      planner(on) {
        if (planner === on) return;
        planner = on;
        const had = edits.size;
        if (!editable()) edits.clear();
        drawBoxes();
        if (had && !edits.size) { recalc(); onChange && onChange(); }
      },
      clear() {
        if (!edits.size) return;
        edits.clear();
        rows.forEach((x) => { const c = col.obtained != null ? x.tr.children[col.obtained] : null; if (c && c._mwHtml != null) { ffxSetHTML(c, c._mwHtml); c._mwHtml = null; } });
        drawBoxes();
        recalc();
        onChange && onChange();
      },
    };
    const saved = boLoad()[key];
    apply(saved);
    if (saved != null && saved !== n) boSave(key, n);
  }

  // ---- Grade Planner ----
  // One button on the course title line (what it does is in its tooltip). While it's on:
  //  - each section's total in its header becomes a box: type what it could end up at (e.g. Quiz 5 -> 7)
  //    and the grand total follows. Inside Quiz and Assignment, each one's marks become boxes too.
  //  - a "+" box under the last section adds a row for anything not on FLEX yet (Final, Project...):
  //    name, expected marks and weightage, typed straight in.
  //  - once the weightages add up to 100, the expected grade shows (FAST's absolute scale).
  // No prediction: every number is yours. Esc cancels.
  const GRADES = [[90, "A+"], [86, "A"], [82, "A-"], [78, "B+"], [74, "B"], [70, "B-"], [66, "C+"], [62, "C"], [58, "C-"], [54, "D+"], [50, "D"], [0, "F"]];
  const gradeFor = (pct) => GRADES.find(([min]) => pct >= min - 1e-9)[1];
  const n2 = (v) => +(+v).toFixed(2);

  function buildWhatIf(stats, cats, raw, show) {
    // A section can be tried if it carries weight (or raw marks, for courses without weightages).
    // Read from the section each time (a Best-of change moves it).
    const readItem = (x) => {
      const r = x.r;
      x.out = raw ? r.rawOut : (r.gradedWeight || r.weight);
      x.real = raw ? r.rawObt : (r.gradedWeight ? r.earned : NaN);
      x.graded = raw ? r.rawOut > 0 : r.gradedWeight > 0;
      return x;
    };
    const items = cats.map((r) => {
      const head = r.table.closest(".card")?.querySelector(".card-header");
      return readItem({ r, val: null, name: head ? txt(head.querySelector(".mw-sec-name") || head) : "Section" });
    }).filter((x) => x.out > 0);
    if (!items.length) return;

    const bar = document.createElement("div");
    bar.className = "mw-wi";
    ffxSetHTML(bar, `
      <button type="button" class="mw-wi-reset mw-hide" title="Clear everything you typed and start again">Reset</button>
      <button type="button" class="mw-wi-btn" aria-pressed="false">Grade Planner</button>`);
    const pane = stats.closest("div.tab-pane");
    const title = pane && pane.querySelector("#accordion > h5, h5");
    if (title) title.before(bar); else stats.after(bar);
    const btnWi = bar.querySelector(".mw-wi-btn"), reset = bar.querySelector(".mw-wi-reset");
    // One Grade Planner: section totals become boxes and, unless the course is on raw marks, a "+" adds rows for
    // what's still to come. The grade shows only once the weightages reach 100.
    let mode = null; // null | "whatif" (raw-marks courses: boxes only) | "plan"
    const onMode = raw ? "whatif" : "plan";
    let plan = []; // rows you add with "+": { name, exp, w }
    let listedW = items.reduce((a, x) => a + x.out, 0);

    const labels = () => {
      btnWi.title = mode ? "Close the Grade Planner and show your real totals (Esc)"
        : raw ? "Change a section's total (e.g. Quiz 5 to 7) and see your new grand total"
        : "Change a section's total (e.g. Quiz 5 to 7) and see your new grand total. Use + to add the Final and the rest, and once it adds up to 100 you'll see your expected grade";
      btnWi.setAttribute("aria-pressed", String(!!mode));
    };

    const calc = () => {
      let obt = 0, out = 0, changed = false, blanks = 0;
      items.forEach((x) => {
        const v = mode && x.val != null ? x.val : x.real;
        if (mode && x.val != null) changed = true;
        if (Number.isFinite(v)) { obt += v; out += x.out; } else if (mode === "plan") blanks++;
      });
      if (mode !== "plan") return { obt, out, changed };
      let totalW = out + items.reduce((a, x) => a + (Number.isFinite(x.val != null ? x.val : x.real) ? 0 : x.out), 0);
      plan.forEach((p) => {
        const w = Number.isFinite(p.w) ? p.w : 0;
        totalW += w;
        // A part with no expected marks yet doesn't count, and there's no grade until every box has some.
        if (Number.isFinite(p.exp)) { obt += p.exp; out += w; changed = true; } else if (w > 0) blanks++;
      });
      const pct = out ? (obt / out) * 100 : NaN;
      const full = Math.abs(totalW - 100) < 0.05;
      return { obt, out, changed: changed || plan.length > 0, edited: changed || plan.length > 0,
        // Short of 100 (or boxes left empty), the grade is a prediction: the same percentage on everything
        // still to come. At 100 with every box filled it's the planned grade.
        plan: { blanks, pct, full, predicted: !full || blanks > 0, grade: Number.isFinite(pct) && out > 0 ? gradeFor(pct) : null } };
    };
    const update = () => {
      const t = calc();
      // While planning, the scaling box is there from the start; "Your total" only changes once you type.
      show(t.changed ? t : mode === "plan" ? { ...t, idle: true } : null);
      reset.classList.toggle("mw-hide", !(mode && t.changed));
    };

    const guard = (el) => ["click", "mousedown", "keydown"].forEach((ev) => el.addEventListener(ev, (e) => e.stopPropagation()));
    const numIn = (cls, label) => {
      const i = document.createElement("input");
      i.type = "number"; i.step = "any"; i.min = "0"; i.className = "mw-wi-input " + cls;
      i.setAttribute("aria-label", label);
      return i;
    };
    const val = (i) => (i.value.trim() === "" ? NaN : Math.max(0, num(i.value)));

    // Boxes in every section header.
    const boxes = () => items.forEach((x) => {
      const card = x.r.table.closest(".card");
      const head = card && card.querySelector(".card-header");
      if (!head) return;
      card.classList.toggle("mw-wi-on", !!mode);
      head.querySelector(".mw-wi-cat")?.remove();
      if (!mode) return;
      const box = document.createElement("div");
      box.className = "mw-wi-cat";
      const inp = numIn("", `Planned total for ${x.name}`);
      box.append(inp);
      ffxInsertHTML(box, "beforeend", `<span class="mw-of">/ ${raw ? n2(x.out) : fmt(x.out)}</span>`);
      inp.max = String(x.out);
      inp.placeholder = x.graded ? n2(x.real) : "-";
      inp.title = x.graded ? `Current total: ${n2(x.real)}` : "Not graded yet: type what you expect";
      inp.value = x.val != null ? x.val : (x.graded ? n2(x.real) : "");
      guard(box);
      inp.addEventListener("input", () => {
        const v = val(inp);
        if (!Number.isFinite(v) || (x.graded && Math.abs(v - x.real) < 0.005)) x.val = null; // back to the real total
        else x.val = v;
        inp.classList.toggle("mw-wi-edited", x.val != null);
        inp.classList.toggle("mw-wi-over", Number.isFinite(v) && v > x.out + 1e-9);
        update();
      });
      inp.classList.toggle("mw-wi-edited", x.val != null);
      head.appendChild(box);
    });

    // Rows you add, under the last section, looking like the sections themselves, then a "+" box.
    const lastCard = items[items.length - 1].r.table.closest(".card");
    const holder = document.createElement("div");
    holder.className = "mw-plan mw-hide";
    if (lastCard) lastCard.parentElement.appendChild(holder);
    const drawPlan = (focusLast) => {
      holder.textContent = "";
      plan.forEach((p, i) => {
        const card = document.createElement("div");
        card.className = "card mw-plan-card";
        ffxSetHTML(card, `<div class="card-header"><div class="mw-plan-line"></div></div>`);
        const line = card.querySelector(".mw-plan-line");
        const name = document.createElement("input");
        name.type = "text"; name.className = "mw-plan-name"; name.placeholder = "Final, Project...";
        name.value = p.name; name.setAttribute("aria-label", "Name");
        const ei = numIn("mw-plan-e", "Expected marks"), wi = numIn("mw-plan-w", "Weightage");
        ei.placeholder = "-"; ei.title = "The marks you expect";
        wi.placeholder = "weight"; wi.title = "Weightage: how many of the 100 marks this is worth";
        ei.value = Number.isFinite(p.exp) ? p.exp : "";
        wi.value = Number.isFinite(p.w) ? p.w : "";
        const x = document.createElement("button");
        x.type = "button"; x.className = "mw-plan-x"; x.textContent = "×"; x.title = "Remove"; x.setAttribute("aria-label", "Remove");
        const nums = document.createElement("div");
        nums.className = "mw-wi-cat mw-plan-nums";
        nums.append(ei, Object.assign(document.createElement("span"), { className: "mw-of", textContent: "/" }), wi, x);
        line.append(name, nums);
        const over = () => ei.classList.toggle("mw-wi-over", Number.isFinite(p.exp) && Number.isFinite(p.w) && p.exp > p.w + 1e-9);
        name.addEventListener("input", () => { p.name = name.value; });
        ei.addEventListener("input", () => { p.exp = val(ei); ei.classList.toggle("mw-wi-edited", Number.isFinite(p.exp)); over(); update(); });
        wi.addEventListener("input", () => { p.w = val(wi); over(); update(); });
        ei.classList.toggle("mw-wi-edited", Number.isFinite(p.exp));
        x.addEventListener("click", () => { plan.splice(i, 1); drawPlan(); update(); });
        holder.appendChild(card);
        if (focusLast && i === plan.length - 1) setTimeout(() => name.focus(), 0);
      });
      const plus = document.createElement("button");
      plus.type = "button"; plus.className = "mw-plan-plus";
      // Drawn, not typed: a "+" character sits off-centre in most fonts.
      ffxSetHTML(plus, '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v14M1 8h14" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>');
      plus.title = "Add something still to come, like the Final or a Project";
      plus.setAttribute("aria-label", plus.title);
      plus.addEventListener("click", () => {
        // A new row starts with whatever weightage is still missing from 100.
        const used = listedW + plan.reduce((a, p) => a + (Number.isFinite(p.w) ? p.w : 0), 0);
        plan.push({ name: "", exp: NaN, w: used < 99.995 ? n2(100 - used) : NaN });
        drawPlan(true); update();
      });
      holder.appendChild(plus);
    };

    const setMode = (m) => {
      mode = m;
      // Each quiz's (or assignment's) marks become boxes inside its section while the planner is open.
      cats.forEach((r) => { try { r.boHooks && r.boHooks.planner(!!mode); } catch (e) { console.warn("[Marks Watcher] best of / planner", e); } });
      labels();
      boxes();
      holder.classList.toggle("mw-hide", mode !== "plan");
      if (mode === "plan") drawPlan();
      update();
    };
    const clearAll = () => {
      cats.forEach((r) => { try { r.boHooks && r.boHooks.clear(); } catch (_) {} });
      items.forEach((x) => { x.val = null; }); plan = [];
    };

    labels();
    // Best-of changed a section: take its new total and out-of; anything you typed for it starts over.
    const sync = () => {
      items.forEach((x) => { const o = x.out, g = x.graded, v = x.real; readItem(x); if (o !== x.out || g !== x.graded || v !== x.real) x.val = null; });
      listedW = items.reduce((a, x) => a + x.out, 0);
      if (mode) { boxes(); update(); }
    };
    btnWi.addEventListener("click", () => setMode(mode ? null : onMode));
    reset.addEventListener("click", () => { clearAll(); setMode(mode); });
    // Esc cancels: everything typed is cleared and the real totals come back.
    window.addEventListener("keydown", (e) => {
      if ((e.key !== "Escape" && e.key !== "Esc") || !mode) return;
      if (pane && !pane.getClientRects().length) return; // another course's tab is the one showing
      if (pane && pane.contains(document.activeElement)) document.activeElement.blur();
      clearAll();
      setMode(null);
    }, true);
    return { sync };
  }

  async function fetchOfficial(courseId) {
    const semSel = document.getElementById("SemId");
    // The URL wins: FLEX opens older terms by ?semid= while its list still shows the latest one.
    const semId = new URLSearchParams(location.search).get("semid") || (semSel && semSel.value);
    if (!courseId || !semId) return null;
    try {
      const res = await fetch("/Student/GetClassAvg", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest" },
        body: new URLSearchParams({ CourseId: courseId, SemID: semId }),
      });
      const data = await res.json();
      return (Array.isArray(data) ? data[0] : data) || null;
    } catch (_) {
      return null;
    }
  }

  // Smooth open/close for a section body. Sections are shown/hidden with mw-closed, not Bootstrap.
  function slide(el, open) {
    const cur = el._mwAnim ? el.getBoundingClientRect().height : null;
    if (el._mwAnim) { el._mwAnim.oncancel = null; el._mwAnim.onfinish = null; el._mwAnim.cancel(); el._mwAnim = null; }
    if (open) el.classList.remove("mw-closed");
    const full = el.scrollHeight;
    const from = cur != null ? cur : (open ? 0 : full), to = open ? full : 0;
    el.style.overflow = "hidden";
    const anim = el.animate(
      [{ height: from + "px", opacity: open ? 0.4 : 1 }, { height: to + "px", opacity: open ? 1 : 0.4 }],
      { duration: Math.min(700, 460 + full / 5), easing: "cubic-bezier(.4,0,.2,1)" }
    );
    el._mwAnim = anim;
    anim.onfinish = () => { el.style.overflow = ""; el._mwAnim = null; if (!open) el.classList.add("mw-closed"); };
    anim.oncancel = () => { el.style.overflow = ""; };
  }

  // Take a section away from Bootstrap so every section opens on its own, with the same animation.
  function makeToggle(btn, body, onChange) {
    const fresh = btn.cloneNode(true); // drops listeners FLEX or Bootstrap attached
    btn.replaceWith(fresh);
    ["data-toggle", "data-target", "onclick", "aria-controls"].forEach((a) => fresh.removeAttribute(a));
    fresh.type = "button";
    body.removeAttribute("data-parent");
    const isOpen = body.classList.contains("show") && !body.classList.contains("mw-closed");
    body.classList.remove("collapse", "show", "collapsing");
    body.style.height = "";
    body.classList.toggle("mw-closed", !isOpen);
    fresh.classList.toggle("collapsed", !isOpen);
    fresh.setAttribute("aria-expanded", String(isOpen));
    fresh.addEventListener("click", (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      const nowOpen = fresh.getAttribute("aria-expanded") !== "true";
      fresh.classList.toggle("collapsed", !nowOpen);
      fresh.setAttribute("aria-expanded", String(nowOpen));
      slide(body, nowOpen);
      onChange && onChange(nowOpen);
    }, true);
    return fresh;
  }

  function fixCourse(pane) {
    const tables = [...pane.querySelectorAll("table.sum_table")];
    let weight = 0, earned = 0, classEarned = 0, classWeight = 0, gradedWeight = 0;
    let rawObt = 0, rawOut = 0, rawClass = 0, rawClassOut = 0;
    let grandTable = null;
    const cats = [];
    let refreshCourse = null; // set below, once the grand total exists

    tables.forEach((table) => {
      const collapse = table.closest(".collapse");
      if (collapse && /Grand_Total/i.test(collapse.id)) { grandTable = table; return; }
      const r = fixCategory(table);
      if (!r) return;
      addSummary(table, r);
      try { setupBestOf(pane, r, () => refreshCourse && refreshCourse()); } catch (e) { console.warn("[Marks Watcher] best of", e); }
      cats.push(r);
      weight += r.weight; earned += r.earned; gradedWeight += r.gradedWeight;
      classEarned += r.classEarned; classWeight += r.classWeight;
      rawObt += r.rawObt; rawOut += r.rawOut; rawClass += r.rawClass; rawClassOut += r.rawClassOut;
    });
    const raw = weight === 0 && (rawOut > 0 || cats.some((r) => r.unweighted)); // no weightages anywhere in this course yet
    // Hand the course's sections to the GPA Planner tab (content/sgpa.js).
    try {
      MARKS.courses.push({
        pane, raw,
        cats: cats.map((r) => {
          const head = r.table.closest(".card")?.querySelector(".card-header");
          return {
            name: head ? txt(head.querySelector(".mw-sec-name") || head) : "Section",
            weight: r.weight, gradedWeight: r.gradedWeight, earned: r.earned, rawObt: r.rawObt, rawOut: r.rawOut,
            rowWeight: r.rowWeight, pendingW: r.pendingW,
            bo: r.bo && !r.unweighted && r.bo.sectionW > 0 ? r.bo : null,
          };
        }),
      });
    } catch (e) { console.warn("[Marks Watcher] gpa planner data", e); }
    if (!grandTable) return;

    // Grand total: its own collapsible box (open by default, remembers your choice),
    // detached from the accordion so opening Quiz etc. doesn't close it.
    const collapse = grandTable.closest(".collapse");
    // Take it out of Bootstrap's hands entirely (no "collapse" class, no data attributes), so FLEX's
    // scripts can't animate or fight over it. We show/hide it ourselves with mw-closed.
    let open = true;
    try { open = localStorage.getItem("mwGrandOpen") !== "0"; } catch (_) {}
    collapse.classList.add("show");
    collapse.classList.toggle("mw-closed", !open);
    let btn = pane.querySelector(`[data-target="#${CSS.escape(collapse.id)}"]`);
    let paintGrand = () => {};
    if (btn) {
      btn = makeToggle(btn, collapse, (o) => { try { localStorage.setItem("mwGrandOpen", o ? "1" : "0"); } catch (_) {} });
      paintGrand = () => {
        const sum = raw
          ? `<b>${+rawObt.toFixed(2)}</b><span class="mw-of"> / ${+rawOut.toFixed(2)} marks</span>`
          : gradedWeight ? `<b>${fmt(earned)}</b><span class="mw-of"> / ${fmt(gradedWeight)}</span>` : `<span class="mw-of">No marks yet</span>`;
        const dot = btn.querySelector(".mw-new-dot");
        ffxSetHTML(btn, `<span class="mw-sec-name">Grand total</span><span class="mw-sum">${sum}</span>`);
        if (dot) btn.querySelector(".mw-sec-name").appendChild(dot);
        if (!raw && gradedWeight) addPct(btn, earned / gradedWeight);
      };
      paintGrand();
      btn.closest(".card")?.classList.add("mw-grand");
    }

    // Class average: the sections' class averages added up (each over the items that have one).
    let classAvg = classWeight ? classEarned : NaN;
    let pct = gradedWeight ? (earned / gradedWeight) * 100 : NaN;
    grandTable.classList.add("mw-hide");
    const stats = document.createElement("div");
    stats.className = "mw-stats" + (raw ? " mw-stats-raw" : "");
    const n2 = (v) => +v.toFixed(2);
    ffxSetHTML(stats, raw ? `
      <div class="mw-stat mw-stat-main"><div class="mw-k">Your marks</div>
        <div class="mw-v">${n2(rawObt)}<span class="mw-of"> / ${n2(rawOut)}</span></div>
        <div class="mw-n">${rawOut ? ((rawObt / rawOut) * 100).toFixed(1) + "%" : "No marks yet"}</div></div>
      <div class="mw-stat mw-raw-avg"><div class="mw-k">Class average</div><div class="mw-v">${rawClassOut ? n2(rawClass) : "–"}</div>
        <div class="mw-n ${Math.abs(rawObt - rawClass) < 1 ? "" : rawObt >= rawClass ? "mw-up" : "mw-down"}">${rawClassOut ? (rawObt >= rawClass ? `You're ${n2(rawObt - rawClass)} above` : `You're ${n2(rawClass - rawObt)} below`) : "&nbsp;"}</div></div>
      <div class="mw-stat mw-note"><div class="mw-k">Weightage not set yet</div>
        <div class="mw-n">Your teacher hasn't entered weightages for this course, so these are raw marks added up. The weighted total will appear once they do.</div></div>` : `
      <div class="mw-stat mw-stat-main"><div class="mw-k">Your total</div>
        <div class="mw-v">${gradedWeight ? fmt(earned) : "–"}<span class="mw-of"> / ${fmt(gradedWeight)}</span></div>
        <div class="mw-n">${Number.isFinite(pct) ? pct.toFixed(1) + "% so far" : "No marks yet"}</div></div>
      <div class="mw-stat mw-avg"><div class="mw-k">Class average</div><div class="mw-v mw-c-avg">${fmt(classAvg) || "–"}</div><div class="mw-n">&nbsp;</div></div>
      <div class="mw-stat mw-minmax"><div class="mw-k">Class min / max</div><div class="mw-v"><span class="mw-c-min">–</span> / <span class="mw-c-max">–</span></div><div class="mw-n">&nbsp;</div></div>
      <div class="mw-stat"><div class="mw-k">Total weightage</div><div class="mw-v mw-c-w">${fmt(weight)}</div><div class="mw-n">&nbsp;</div></div>`);
    grandTable.parentElement.insertBefore(stats, grandTable);
    // Grade Planner: "Your total" shows the planned total, and goes back after.
    const main = stats.querySelector(".mw-stat-main");
    let mainHtml = main.innerHTML;
    // Scaling takes the place of "Total weightage" while planning. Additive and multiplicative scaling are
    // separate things, so each has its own box and its own result (never combined).
    const lastStat = stats.querySelector(".mw-stat:last-child");
    let scaleEl = null, lastT = null;
    const scaleBox = () => {
      if (scaleEl) return scaleEl;
      scaleEl = document.createElement("div");
      scaleEl.className = "mw-stat mw-scale mw-hide";
      ffxSetHTML(scaleEl, `<div class="mw-k">Scaling</div>
        <div class="mw-scale-cols">
          <div class="mw-scale-cell" title="Additive: marks added to your total (out of 100)">
            <div class="mw-scale-in"><span class="mw-scale-op">+</span><input type="number" step="any" class="mw-wi-input mw-scale-add" placeholder="0" aria-label="Additive scaling: marks added"></div>
            <div class="mw-scale-out"></div>
          </div>
          <div class="mw-scale-cell" title="Multiplicative: your total multiplied by a factor">
            <div class="mw-scale-in"><span class="mw-scale-op">\u00d7</span><input type="number" step="any" min="0" class="mw-wi-input mw-scale-mul" placeholder="1" aria-label="Multiplicative scaling: multiply by"></div>
            <div class="mw-scale-out"></div>
          </div>
        </div>`);
      scaleEl.querySelectorAll("input").forEach((i) => i.addEventListener("input", () => lastT && showWhatIf(lastT)));
      lastStat.after(scaleEl);
      return scaleEl;
    };
    const showScale = (t) => {
      const on = !!(t && t.plan);
      if (!on && !scaleEl) return;
      const el = scaleBox();
      el.classList.toggle("mw-hide", !on);
      lastStat.classList.toggle("mw-hide", on);
      if (!on) { el.querySelectorAll("input").forEach((i) => { i.value = ""; }); return; }
      const p = t.plan;
      const one = (sel, fn) => {
        const inp = el.querySelector(sel), out = inp.closest(".mw-scale-cell").querySelector(".mw-scale-out"), v = num(inp.value);
        if (!Number.isFinite(p.pct) || !Number.isFinite(v)) { ffxSetHTML(out, "&nbsp;"); out.title = ""; return; }
        const sp = Math.max(0, Math.min(100, fn(p.pct, v)));
        // The grade once the plan reaches 100; until then, the scaled percentage.
        ffxSetHTML(out, p.grade ? `<b class="mw-scale-grade">${gradeFor(sp)}</b>` : "&nbsp;");
        out.title = p.grade ? `${sp.toFixed(1)}%: your ${p.predicted ? "predicted " : ""}${p.grade} becomes ${gradeFor(sp)}` : "";
      };
      one(".mw-scale-add", (pct, v) => pct + v);
      one(".mw-scale-mul", (pct, v) => pct * v);
    };
    const showWhatIf = (t) => {
      lastT = t;
      showScale(t);
      main.classList.toggle("mw-wi-total", !!t && !t.idle);
      if (!t) { ffxSetHTML(main, mainHtml); return; }
      const f = (v) => (raw ? String(n2(v)) : fmt(v));
      const was = raw ? `${f(rawObt)} / ${f(rawOut)}` : gradedWeight ? `${fmt(earned)} / ${fmt(gradedWeight)}` : "no marks";
      if (t.plan) {
        const p = t.plan;
        const note = t.idle ? "&nbsp;" : `Current: ${was}`;
        const tip = p.predicted ? `Predicted: what you'd get scoring ${Number.isFinite(p.pct) ? p.pct.toFixed(1) : "the same"}% on everything still to come (FAST absolute scale)` : "FAST absolute scale";
        ffxSetHTML(main, `<div class="mw-k">Your total</div>
          <div class="mw-v mw-v-plan">${f(t.obt)}<span class="mw-of"> / ${n2(t.out)}</span>${p.grade ? `<span class="mw-grade${p.predicted ? " mw-grade-pred" : ""}" title="${tip}">${p.grade}</span>` : ""}</div>
          <div class="mw-n">${note}</div>`);
        return;
      }
      ffxSetHTML(main, `<div class="mw-k">Your total</div>
        <div class="mw-v">${f(t.obt)}<span class="mw-of"> / ${f(t.out)}</span></div>
        <div class="mw-n">Current: ${was}</div>`);
    };
    let planner = null;
    try { planner = buildWhatIf(stats, cats, raw, showWhatIf); } catch (e) { console.warn("[Marks Watcher] what-if", e); }
    const diffEl = stats.querySelector(".mw-avg .mw-n");
    const usesPicker = cats.some((r) => r.bo);
    const avgEl = stats.querySelector(".mw-c-avg");
    if (usesPicker && avgEl) avgEl.title = "Calculated from the section averages using the selected assessment counts";
    let officialAvg = NaN;
    const showDiff = (avg) => {
      if (raw || !Number.isFinite(avg) || !gradedWeight) return;
      const d = earned - avg;
      // Within about one mark of the average is "level": no colour. Red/green only for a real gap.
      diffEl.className = "mw-n " + (Math.abs(d) < 1 ? "" : d >= 0 ? "mw-up" : "mw-down");
      diffEl.textContent = d >= 0 ? `You're ${d.toFixed(2)} above` : `You're ${Math.abs(d).toFixed(2)} below`;
    };
    showDiff(classAvg);
    const grandCard = btn && btn.closest(".card");
    const title = pane.querySelector("#accordion > h5, h5");
    if (grandCard && title && title.parentElement === grandCard.parentElement) title.after(grandCard);
    const tbody = stats;

    // Best of N changed a section: add the sections up again and repaint everything that depends on them.
    refreshCourse = () => {
      weight = earned = classEarned = classWeight = gradedWeight = 0;
      rawObt = rawOut = rawClass = rawClassOut = 0;
      cats.forEach((r) => {
        weight += r.weight; earned += r.earned; gradedWeight += r.gradedWeight;
        classEarned += r.classEarned; classWeight += r.classWeight;
        rawObt += r.rawObt; rawOut += r.rawOut; rawClass += r.rawClass; rawClassOut += r.rawClassOut;
      });
      classAvg = classWeight ? classEarned : NaN;
      pct = gradedWeight ? (earned / gradedWeight) * 100 : NaN;
      paintGrand();
      mainHtml = raw
        ? `<div class="mw-k">Your marks</div><div class="mw-v">${n2(rawObt)}<span class="mw-of"> / ${n2(rawOut)}</span></div>
          <div class="mw-n">${rawOut ? ((rawObt / rawOut) * 100).toFixed(1) + "%" : "&nbsp;"}</div>`
        : `<div class="mw-k">Your total</div><div class="mw-v">${gradedWeight ? fmt(earned) : "–"}<span class="mw-of"> / ${fmt(gradedWeight)}</span></div>
          <div class="mw-n">${Number.isFinite(pct) ? pct.toFixed(1) + "% so far" : "No marks yet"}</div>`;
      if (!lastT) ffxSetHTML(main, mainHtml);
      if (raw) {
        const ra = stats.querySelector(".mw-raw-avg");
        if (ra) ffxSetHTML(ra, `<div class="mw-k">Class average</div><div class="mw-v">${rawClassOut ? n2(rawClass) : "–"}</div>
          <div class="mw-n ${Math.abs(rawObt - rawClass) < 1 ? "" : rawObt >= rawClass ? "mw-up" : "mw-down"}">${rawClassOut ? (rawObt >= rawClass ? `You're ${n2(rawObt - rawClass)} above` : `You're ${n2(rawClass - rawObt)} below`) : "&nbsp;"}</div>`);
      } else {
        const wEl = stats.querySelector(".mw-c-w");
        if (wEl) wEl.textContent = fmt(weight);
        avgEl.textContent = fmt(Number.isFinite(officialAvg) ? officialAvg : classAvg) || "–";
        diffEl.className = "mw-n"; diffEl.textContent = "\u00a0";
        showDiff(Number.isFinite(officialAvg) ? officialAvg : classAvg);
      }
      try { planner && planner.sync(); } catch (e) { console.warn("[Marks Watcher] best of / planner", e); }
      // Keep the GPA Planner tab's copy in step.
      try {
        const entry = globalThis.ffxMarks && globalThis.ffxMarks.courses.find((c) => c.pane === pane);
        if (entry) cats.forEach((r, i) => {
          const c = entry.cats[i];
          if (c) Object.assign(c, { weight: r.weight, gradedWeight: r.gradedWeight, earned: r.earned, rawObt: r.rawObt, rawOut: r.rawOut, rowWeight: r.rowWeight, pendingW: r.pendingW });
        });
      } catch (_) {}
    };

    const foot = pane.querySelector('tr[class^="totalColumn_"]');
    const courseId = foot ? foot.className.match(/totalColumn_(\d+)/)?.[1] : null;
    if (raw) return;
    fetchOfficial(courseId).then((d) => {
      if (d) ["CLASS_AVG", "CLASS_MIN", "CLASS_MAX", "CLASS_STD"].forEach((k) => {
        const v = parseFloat(d[k]); d[k] = Number.isFinite(v) ? v : NaN; // server sometimes sends strings or null
      });
      // Before FLEX publishes the stats it can answer with all zeros: treat that as "no data".
      if (d && [d.CLASS_AVG, d.CLASS_MIN, d.CLASS_MAX].every((v) => !Number.isFinite(v) || v === 0)) d = null;
      const mm = tbody.querySelector(".mw-minmax");
      if (!d || !(Number.isFinite(d.CLASS_MIN) || Number.isFinite(d.CLASS_MAX))) { if (mm) { mm.classList.add("mw-dim"); mm.querySelector(".mw-n").textContent = " "; } }
      if (!d) return;
      const set = (sel, v) => { if (Number.isFinite(v)) tbody.querySelector(sel).textContent = v.toFixed(2); };
      if (!usesPicker && Number.isFinite(d.CLASS_AVG)) {
        officialAvg = d.CLASS_AVG;
        set(".mw-c-avg", officialAvg);
        showDiff(officialAvg);
      }
      set(".mw-c-min", d.CLASS_MIN);
      set(".mw-c-max", d.CLASS_MAX);
    });
  }

  // Grade chart: a small box to the left of the marks panel listing each grade and its percentage (FAST absolute scale).
  function gradeChart() {
    const panel = document.querySelector(".m-portlet");
    if (!panel || panel.querySelector(".mw-gc")) return;
    const rows = GRADES.map(([min, g], i) => `<tr><td>${g}</td><td>${g === "F" ? "\u2264 49" : i ? `${min}–${GRADES[i - 1][0] - 1}` : `\u2265 ${min}`}</td></tr>`).join("");
    const box = document.createElement("aside");
    box.className = "mw-gc";
    ffxSetHTML(box, `<div class="mw-gc-title">Grade Chart</div><table><tbody>${rows}</tbody></table>`);
    box.hidden = true;
    panel.classList.add("mw-gc-host");
    panel.prepend(box);
    // Hidden until you click "Grade Chart" (next to Grade Planner on every course).
    const btns = [];
    document.querySelectorAll("div.tab-pane[id]").forEach((pane) => {
      let bar = pane.querySelector(".mw-wi");
      if (!bar) {
        const title = pane.querySelector("#accordion > h5, h5");
        if (!title) return;
        bar = document.createElement("div");
        bar.className = "mw-wi";
        title.before(bar);
      }
      const b = document.createElement("button");
      b.type = "button"; b.className = "mw-gc-btn"; b.textContent = "Grade Chart";
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => {
        box.hidden = !box.hidden;
        btns.forEach((x) => x.setAttribute("aria-pressed", String(!box.hidden)));
        if (!box.hidden) fit();
      });
      bar.prepend(b);
      btns.push(b);
    });
    // Beside the panel when there's room, otherwise above the marks inside it.
    const fit = () => {
      const side = document.querySelector(".m-aside-left, #m_aside_left");
      const left = side ? side.getBoundingClientRect().right : 0;
      box.classList.toggle("mw-gc-in", panel.getBoundingClientRect().left - left < 160);
    };
    fit();
    window.addEventListener("resize", fit);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(panel);
    document.addEventListener("transitionend", fit, true);
  }

  // "New" dots: marks that changed since you last opened this page get a dot on the row, the
  // section header and the course tab. Only your own marks count (weight, obtained, out of), not
  // class averages. What you saw is remembered per semester; the first visit marks nothing.
  function snapshotMarks() {
    const now = {}, rows = {};
    document.querySelectorAll("div.tab-pane[id] table.sum_table").forEach((table) => {
      const coll = table.closest(".collapse");
      if (!coll || /Grand_Total/i.test(coll.id)) return;
      const col = columnMap(table);
      if (col.obtained == null) return;
      table.querySelectorAll("tr.calculationrow").forEach((tr, i) => {
        const c = tr.children;
        const key = `${coll.id}|${i}`;
        now[key] = [col.weight, col.obtained, col.total].map((j) => (j != null ? txt(c[j]) : "")).join("|");
        rows[key] = tr;
      });
    });
    return { now, rows };
  }
  function showNewMarks({ now, rows }) {
    const sem = new URLSearchParams(location.search).get("semid") || (document.getElementById("SemId") || {}).value || "default";
    chrome.storage.local.get("marksSeen", ({ marksSeen = {} }) => {
      const before = marksSeen[sem];
      const saved = { ...now };
      const fresh = {}; // course pane id -> keys still unseen
      if (before) {
        const dot = (el, title) => {
          if (!el || el.querySelector(":scope > .mw-new-dot")) return;
          const d = document.createElement("span");
          d.className = "mw-new-dot"; d.title = title;
          el.appendChild(d);
        };
        for (const [key, val] of Object.entries(now)) {
          if (before[key] === val) continue;
          const obt = val.split("|")[1];
          if (!obt || obt === "-") continue; // still not graded: nothing to see
          const tr = rows[key];
          tr.classList.add("mw-new-row");
          dot(tr.children[0], "New since you last looked");
          const coll = tr.closest(".collapse");
          const btn = coll && document.querySelector(`[data-target="#${CSS.escape(coll.id)}"]`);
          dot(btn && (btn.querySelector(".mw-sec-name") || btn), "New marks in this section");
          const pane = tr.closest("div.tab-pane[id]");
          dot(pane && document.querySelector(`.m-tabs__link[href$="#${CSS.escape(pane.id)}"]`), "New marks");
          // Not seen until you open this course: keep the old value so the dot comes back next time.
          if (pane) {
            (fresh[pane.id] = fresh[pane.id] || []).push(key);
            if (key in before) saved[key] = before[key]; else delete saved[key];
          }
        }
      }
      marksSeen[sem] = saved;
      chrome.storage.local.set({ marksSeen });

      // Opening a course counts as seeing it: its tab dot goes now, its row dots once you leave it.
      const seenCourse = (pane) => {
        const keys = fresh[pane.id];
        if (!keys) return;
        delete fresh[pane.id];
        chrome.storage.local.get("marksSeen", ({ marksSeen: m = {} }) => {
          m[sem] = { ...(m[sem] || {}), ...Object.fromEntries(keys.map((k) => [k, now[k]])) };
          chrome.storage.local.set({ marksSeen: m });
        });
        document.querySelector(`.m-tabs__link[href$="#${CSS.escape(pane.id)}"] > .mw-new-dot`)?.remove();
        const leave = new MutationObserver(() => {
          if (pane.classList.contains("active")) return;
          leave.disconnect();
          pane.querySelectorAll(".mw-new-dot").forEach((d) => d.remove());
          pane.querySelectorAll(".mw-new-row").forEach((r) => r.classList.remove("mw-new-row"));
        });
        leave.observe(pane, { attributes: true, attributeFilter: ["class"] });
      };
      Object.keys(fresh).forEach((id) => {
        const pane = document.getElementById(id);
        if (!pane) return;
        if (pane.classList.contains("active")) { seenCourse(pane); return; }
        const open = new MutationObserver(() => {
          if (!pane.classList.contains("active")) return;
          open.disconnect();
          seenCourse(pane);
        });
        open.observe(pane, { attributes: true, attributeFilter: ["class"] });
      });
    });
  }

  // Shared with the GPA Planner tab (content/sgpa.js), which runs right after this file.
  const MARKS = globalThis.ffxMarks = { courses: [], GRADES, gradeFor, slide, boCompute, boSelection };

  function run() {
    if (document.documentElement.dataset.mwMarks) return;
    document.documentElement.dataset.mwMarks = "1";
    let seen = null;
    try { seen = snapshotMarks(); } catch (e) { console.warn("[Marks Watcher] new marks", e); }
    // One broken course must not stop the rest, so each step is guarded.
    document.querySelectorAll("div.tab-pane[id]").forEach((pane) => {
      try { fixCourse(pane); } catch (e) { console.warn("[Marks Watcher]", pane.id, e); }
    });
    try { gradeChart(); } catch (e) { console.warn("[Marks Watcher] grade chart", e); }
    try { if (seen) showNewMarks(seen); } catch (e) { console.warn("[Marks Watcher] new marks", e); }
    // FLEX gives every course the same id="accordion", which made CL2001 close sections behind you.
    // We run all section toggles ourselves: independent, and animated.
    document.querySelectorAll("div.tab-pane[id] .card-header [data-target]").forEach((btn) => {
      try {
        const body = document.getElementById(btn.getAttribute("data-target").replace(/^#/, ""));
        if (body) makeToggle(btn, body);
      } catch (e) { console.warn("[Marks Watcher] toggle", e); }
    });

    // Semester picker: move FLEX's form from its own floating row above the panel into the top header,
    // centred above the marks panel. The form itself is untouched, so changing semester still works.
    try {
      const sem = document.getElementById("SemId");
      const form = sem && sem.closest("form");
      const header = document.querySelector(".m-header");
      const panel = document.querySelector(".m-portlet");
      if (form && header && panel && !header.contains(form)) {
        form.classList.add("mw-sem-form");
        form.querySelectorAll("br").forEach((x) => x.remove());
        const box = document.createElement("div");
        box.className = "mw-sem-box";
        box.appendChild(form);
        header.appendChild(box);
        // Keep it centred over the marks panel (the panel moves when the sidebar collapses or the window resizes).
        const place = () => {
          const h = header.getBoundingClientRect(), p = panel.getBoundingClientRect();
          box.style.left = (p.left + p.width / 2 - h.left) + "px";
        };
        place();
        window.addEventListener("resize", place);
        if (window.ResizeObserver) new ResizeObserver(place).observe(panel);
        // Follow the panel frame by frame while the sidebar animates, so the picker glides instead of jumping.
        let until = 0, ticking = false;
        const follow = (ms = 450) => {
          until = Math.max(until, performance.now() + ms);
          if (ticking) return;
          ticking = true;
          const step = () => { place(); if (performance.now() < until) requestAnimationFrame(step); else ticking = false; };
          requestAnimationFrame(step);
        };
        document.addEventListener("transitionstart", () => follow(), true);
        document.addEventListener("transitionend", place, true);
        new MutationObserver(() => follow()).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      }
    } catch (e) { console.warn("[Marks Watcher] semester", e); }

    // Every course starts the same way: Grand total open, the other sections closed.
    const resetPane = (pane) => {
      if (!pane) return;
      pane.querySelectorAll(".card").forEach((card) => {
        const btn = card.querySelector(".card-header .btn-link");
        const body = card.querySelector(".card-header + div");
        if (!btn || !body) return;
        const open = card.classList.contains("mw-grand");
        if (body._mwAnim) { body._mwAnim.onfinish = null; body._mwAnim.cancel(); body._mwAnim = null; }
        body.style.overflow = "";
        body.classList.toggle("mw-closed", !open);
        btn.classList.toggle("collapsed", !open);
        btn.setAttribute("aria-expanded", String(open));
      });
    };
    document.querySelectorAll("div.tab-pane[id]").forEach(resetPane);
    document.addEventListener("click", (e) => {
      const link = e.target.closest('a[data-toggle="tab"], .m-tabs__link, .nav-tabs .nav-link');
      if (!link) return;
      const id = (link.getAttribute("href") || "").split("#")[1];
      if (id) resetPane(document.getElementById(id));
    }, true);
  }

  // FLEX may fill in its Total rows a moment after the page loads. Wait up to 1.2 s for the section weights.
  function whenTotalsReady(go) {
    const started = Date.now();
    const pending = () => [...document.querySelectorAll('tr[class^="totalColumn_"]')].some((foot) => {
      const w = foot.querySelector(".totalColweightage");
      if (!w || txt(w)) return false;
      return [...foot.parentElement.querySelectorAll("tr.calculationrow")].some((tr) => /\d/.test(txt(tr)));
    });
    const tick = () => { if (!pending() || Date.now() - started > 1200) go(); else setTimeout(tick, 150); };
    tick();
  }
  const start = () => whenTotalsReady(run);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
