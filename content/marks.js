// Marks Watcher: fixes the totals on the FLEX StudentMarks page, inside FLEX's own sections.
//  - Each category's totals come from FLEX's own "Total" row, unchanged, so "best of N"
//    sections (e.g. best 7 of 11 quizzes) match FLEX exactly.
//  - "Grand Total Marks" is always open and filled in, using FLEX's own class stats request.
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
    const r = { weight: 0, earned: 0, classEarned: 0, classWeight: 0, gradedWeight: 0, rawObt: 0, rawOut: 0, rawClass: 0, rawClassOut: 0, table };

    table.querySelectorAll("tr.calculationrow").forEach((tr) => {
      const cells = tr.children;
      const w = num(txt(cells[col.weight]));
      const o = num(txt(cells[col.obtained]));
      const t = num(txt(cells[col.total]));
      const a = col.avg != null ? num(txt(cells[col.avg])) : NaN;
      if (Number.isFinite(w)) r.weight += w;
      if (!(Number.isFinite(t) && t > 0)) return;
      // "-" stays exactly as FLEX shows it: not graded, not relabelled.
      if (!Number.isFinite(o)) return; // not graded yet
      r.rawObt += o; r.rawOut += t;
      if (Number.isFinite(a)) { r.rawClass += a; r.rawClassOut += t; }
      if (!Number.isFinite(w)) return;
      r.gradedWeight += w;
      r.earned += (o / t) * w;
      if (Number.isFinite(a)) { r.classEarned += (a / t) * w; r.classWeight += w; }
    });

    // Teacher hasn't set weightages yet (all 0): fall back to raw marks.
    r.unweighted = r.weight === 0 && r.rawOut > 0;
    const foot = table.querySelector('tr[class^="totalColumn_"]');
    const cell = (sel) => (foot ? foot.querySelector(sel) : null);
    const flexW = num(txt(cell(".totalColweightage")));
    const flexO = num(txt(cell(".totalColObtMarks")));
    if (foot && r.unweighted) {
      const set = (sel, v) => { const c = cell(sel); if (c) c.textContent = v; };
      set(".totalColweightage", "Not set");
      set(".totalColObtMarks", `${+r.rawObt.toFixed(2)} / ${+r.rawOut.toFixed(2)}`);
      if (r.rawClassOut) set(".totalColAverageMarks", fmt(r.rawClass));
      foot.classList.add("mw-total-row");
    } else if (foot && Number.isFinite(flexW)) {
      // FLEX's own Total row is the truth: it knows about "best of N" (dropped quizzes etc.),
      // which adding up the rows can't. Show its numbers exactly and use them everywhere.
      r.weight = flexW;
      r.earned = Number.isFinite(flexO) ? flexO : 0;
      r.gradedWeight = Number.isFinite(flexO) ? flexW : 0;
      // Class average: FLEX's Total row doesn't give one, so use the average share of marks the class
      // got on the graded rows, applied to FLEX's section weight. For "best of N" sections this
      // averages every assessment, which is the closest we can get from the per-row averages.
      const classFrac = r.classWeight ? r.classEarned / r.classWeight : NaN;
      if (Number.isFinite(classFrac) && r.gradedWeight) { r.classEarned = classFrac * r.gradedWeight; r.classWeight = r.gradedWeight; }
      else { r.classEarned = 0; r.classWeight = 0; }
      r.fromFlex = true;
      foot.classList.add("mw-total-row");
    }
    const coll = table.closest(".collapse");
    const btn = coll && document.querySelector(`[data-target="#${CSS.escape(coll.id)}"]`);
    tidyTable(table, btn ? txt(btn) : "");
    return r;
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
    btn.insertAdjacentHTML("beforeend", `<span class="mw-sec-name"></span><span class="mw-sum">${
      r.unweighted
        ? `<b>${+r.rawObt.toFixed(2)}</b><span class="mw-of"> / ${+r.rawOut.toFixed(2)} marks \u00b7 ${((r.rawObt / r.rawOut) * 100).toFixed(0)}%</span>`
        : r.gradedWeight ? `<b>${fmt(r.earned)}</b><span class="mw-of"> / ${fmt(r.gradedWeight)}</span>` : `<span class="mw-of">Not graded yet</span>`
    }</span>`);
    btn.querySelector(".mw-sec-name").textContent = name;
    const frac = r.unweighted ? NaN : (r.gradedWeight ? r.earned / r.gradedWeight : NaN);
    addPct(btn, frac);
  }

  // A plain percentage after the total; low scores get a warning tint.
  function addPct(btn, frac) {
    if (!Number.isFinite(frac)) return;
    const pct = Math.round(frac * 100);
    const sum = btn.querySelector(".mw-sum");
    if (!sum || sum.querySelector(".mw-pct")) return;
    sum.insertAdjacentHTML("beforeend", `<span class="mw-pct${pct < 50 ? " mw-pct-low" : ""}">${pct}%</span>`);
  }

  // ---- What-If and Grade Planner ----
  // Two buttons on the course title line (what they do is in their tooltips):
  //  - What-If: each section's total in its header becomes a box. Type what a section could end up at
  //    (e.g. Quiz 5 -> 7) and the grand total follows. Nothing inside a section is editable.
  //  - Grade Planner: the same boxes for graded sections, plus a list of what's still to come (ungraded
  //    sections and anything not on FLEX yet, like the Final), each with a weightage you can change and the
  //    marks you expect. Shows the expected total and the grade on FAST's absolute scale. No prediction:
  //    every number comes from you.
  // Esc cancels either one.
  const GRADES = [[90, "A+"], [86, "A"], [82, "A-"], [78, "B+"], [74, "B"], [70, "B-"], [66, "C+"], [62, "C"], [58, "C-"], [54, "D+"], [50, "D"], [0, "F"]];
  const gradeFor = (pct) => GRADES.find(([min]) => pct >= min - 1e-9)[1];
  const n2 = (v) => +(+v).toFixed(2);

  function buildWhatIf(stats, cats, raw, show) {
    // A section can be tried if it carries weight (or raw marks, for courses without weightages).
    const items = cats.map((r) => {
      const out = raw ? r.rawOut : (r.gradedWeight || r.weight);
      const real = raw ? r.rawObt : (r.gradedWeight ? r.earned : NaN);
      const head = r.table.closest(".card")?.querySelector(".card-header");
      return { r, out, real, graded: raw ? r.rawOut > 0 : r.gradedWeight > 0, val: null, name: head ? txt(head.querySelector(".mw-sec-name") || head) : "Section" };
    }).filter((x) => x.out > 0);
    if (!items.length) return;

    const bar = document.createElement("div");
    bar.className = "mw-wi";
    bar.innerHTML = `
      <button type="button" class="mw-wi-reset mw-hide" title="Clear everything you typed and start again">Reset</button>
      ${raw ? "" : `<button type="button" class="mw-wi-plan-btn" aria-pressed="false">Grade Planner</button>`}
      <button type="button" class="mw-wi-btn" aria-pressed="false">What-If</button>`;
    const pane = stats.closest("div.tab-pane");
    const title = pane && pane.querySelector("#accordion > h5, h5");
    if (title) title.before(bar); else stats.after(bar);
    const btnWi = bar.querySelector(".mw-wi-btn"), btnPlan = bar.querySelector(".mw-wi-plan-btn"), reset = bar.querySelector(".mw-wi-reset");
    let mode = null; // null | "whatif" | "plan"

    // Grade Planner rows: ungraded FLEX sections (weightage from FLEX) and, for what's left of 100, a Final.
    const listedW = items.reduce((a, x) => a + x.out, 0);
    const freshPlan = () => {
      const rows = items.filter((x) => !x.graded).map((x) => ({ item: x, name: x.name, w: n2(x.out), exp: NaN }));
      const left = n2(100 - listedW);
      if (left > 0.004) rows.push({ name: "Final", w: left, exp: NaN, own: true });
      return rows;
    };
    let plan = freshPlan();

    const labels = () => {
      btnWi.title = mode === "whatif" ? "Close What-If and show your real totals (Esc)"
        : "Change a section's total (e.g. Quiz 5 to 7) and see your new grand total";
      btnWi.setAttribute("aria-pressed", String(mode === "whatif"));
      if (btnPlan) {
        btnPlan.title = mode === "plan" ? "Close the Grade Planner (Esc)"
          : "Add the Final and other remaining parts with their weightage and the marks you expect, and see your expected grade";
        btnPlan.setAttribute("aria-pressed", String(mode === "plan"));
      }
    };

    const calc = () => {
      let obt = 0, out = 0, changed = false, blanks = 0;
      items.forEach((x) => {
        if (mode === "plan" && !x.graded) return; // these are in the planner list
        const v = mode && x.val != null ? x.val : x.real;
        if (mode && x.val != null) changed = true;
        if (Number.isFinite(v)) { obt += v; out += x.out; }
      });
      if (mode !== "plan") return { obt, out, changed };
      plan.forEach((p) => {
        const w = Number.isFinite(p.w) ? p.w : 0;
        // A part with no expected marks yet doesn't count, and there's no grade until every part has some.
        if (Number.isFinite(p.exp)) { obt += p.exp; out += w; changed = true; } else if (w > 0) blanks++;
      });
      const pct = out ? (obt / out) * 100 : NaN;
      const totalW = out + plan.reduce((a, p) => a + (!Number.isFinite(p.exp) && Number.isFinite(p.w) ? p.w : 0), 0);
      return { obt, out, changed: true, edited: changed, plan: { blanks, pct, totalW, grade: Number.isFinite(pct) && !blanks ? gradeFor(pct) : null } };
    };
    const update = () => {
      const t = calc();
      show(mode === "plan" || t.changed ? t : null);
      reset.classList.toggle("mw-hide", !(mode && (mode === "plan" ? t.edited || planEdited() : t.changed)));
    };
    const planEdited = () => JSON.stringify(plan.map((p) => [p.name, p.w, p.exp])) !== JSON.stringify(freshPlan().map((p) => [p.name, p.w, p.exp]));

    // Boxes in section headers (graded sections in the planner; every section in What-If).
    const boxes = () => items.forEach((x) => {
      const card = x.r.table.closest(".card");
      const head = card && card.querySelector(".card-header");
      if (!head) return;
      const want = mode === "whatif" || (mode === "plan" && x.graded);
      card.classList.toggle("mw-wi-on", want);
      head.querySelector(".mw-wi-cat")?.remove();
      if (!want) return;
      const box = document.createElement("div");
      box.className = "mw-wi-cat";
      box.innerHTML = `<input type="number" step="any" min="0" class="mw-wi-input"><span class="mw-of">/ ${raw ? n2(x.out) : fmt(x.out)}</span>`;
      const inp = box.querySelector("input");
      inp.max = String(x.out);
      inp.placeholder = x.graded ? n2(x.real) : "-";
      inp.title = x.graded ? `Real total: ${n2(x.real)}` : "Not graded yet";
      inp.setAttribute("aria-label", `What-if total for ${x.name}`);
      inp.value = x.val != null ? x.val : (x.graded ? n2(x.real) : "");
      ["click", "mousedown", "keydown"].forEach((ev) => box.addEventListener(ev, (e) => e.stopPropagation()));
      inp.addEventListener("input", () => {
        const v = inp.value.trim() === "" ? NaN : num(inp.value);
        if (!Number.isFinite(v) || (x.graded && Math.abs(v - x.real) < 0.005)) x.val = null; // back to the real total
        else x.val = Math.max(0, v);
        inp.classList.toggle("mw-wi-edited", x.val != null);
        inp.classList.toggle("mw-wi-over", Number.isFinite(v) && v > x.out + 1e-9);
        update();
      });
      inp.classList.toggle("mw-wi-edited", x.val != null);
      head.appendChild(box);
    });

    // The planner list, under the grand total figures.
    const panel = document.createElement("div");
    panel.className = "mw-plan mw-hide";
    stats.after(panel);
    const drawPlan = () => {
      panel.innerHTML = `<div class="mw-plan-head"><span>Still to come</span><span>Weightage</span><span>Expected marks</span><span></span></div>`;
      plan.forEach((p, i) => {
        const row = document.createElement("div");
        row.className = "mw-plan-row";
        row.innerHTML = `<span class="mw-plan-name"></span>
          <span><input type="number" step="any" min="0" class="mw-wi-input mw-plan-w" title="Weightage: how many of the 100 marks this part is worth"></span>
          <span class="mw-plan-exp"><input type="number" step="any" min="0" class="mw-wi-input mw-plan-e" placeholder="-" title="The marks you expect, out of its weightage"><span class="mw-of"></span></span>
          <span>${p.own ? `<button type="button" class="mw-plan-x" title="Remove this row" aria-label="Remove">×</button>` : ""}</span>`;
        const name = row.querySelector(".mw-plan-name");
        if (p.own) {
          const ni = document.createElement("input");
          ni.type = "text"; ni.className = "mw-wi-input mw-plan-n"; ni.value = p.name; ni.title = "Name (just for you)";
          ni.addEventListener("input", () => { p.name = ni.value; update(); });
          name.appendChild(ni);
        } else name.textContent = p.name;
        const wi = row.querySelector(".mw-plan-w"), ei = row.querySelector(".mw-plan-e"), of = row.querySelector(".mw-of");
        wi.value = Number.isFinite(p.w) ? p.w : "";
        ei.value = Number.isFinite(p.exp) ? p.exp : "";
        const ofText = () => { of.textContent = `/ ${Number.isFinite(p.w) ? n2(p.w) : "–"}`; ei.max = Number.isFinite(p.w) ? String(p.w) : ""; };
        const over = () => ei.classList.toggle("mw-wi-over", Number.isFinite(p.exp) && Number.isFinite(p.w) && p.exp > p.w + 1e-9);
        ofText();
        wi.addEventListener("input", () => { p.w = wi.value.trim() === "" ? NaN : Math.max(0, num(wi.value)); ofText(); over(); update(); });
        ei.addEventListener("input", () => { p.exp = ei.value.trim() === "" ? NaN : Math.max(0, num(ei.value)); ei.classList.toggle("mw-wi-edited", Number.isFinite(p.exp)); over(); update(); });
        ei.classList.toggle("mw-wi-edited", Number.isFinite(p.exp));
        row.querySelector(".mw-plan-x")?.addEventListener("click", () => { plan.splice(i, 1); drawPlan(); update(); });
        panel.appendChild(row);
      });
      const add = document.createElement("button");
      add.type = "button"; add.className = "mw-plan-add"; add.textContent = "+ Add";
      add.title = "Add another part that's still to come, like a Project";
      add.addEventListener("click", () => {
        plan.push({ name: "", w: NaN, exp: NaN, own: true });
        drawPlan(); update();
        panel.querySelectorAll(".mw-plan-n")[panel.querySelectorAll(".mw-plan-n").length - 1]?.focus();
      });
      panel.appendChild(add);
    };

    const setMode = (m) => {
      mode = m;
      labels();
      boxes();
      panel.classList.toggle("mw-hide", mode !== "plan");
      if (mode === "plan") drawPlan();
      update();
    };
    const clearAll = () => { items.forEach((x) => { x.val = null; }); plan = freshPlan(); };

    labels();
    btnWi.addEventListener("click", () => setMode(mode === "whatif" ? null : "whatif"));
    btnPlan?.addEventListener("click", () => setMode(mode === "plan" ? null : "plan"));
    reset.addEventListener("click", () => { clearAll(); setMode(mode); });
    // Esc cancels: everything typed is cleared and the real totals come back.
    window.addEventListener("keydown", (e) => {
      if ((e.key !== "Escape" && e.key !== "Esc") || !mode) return;
      if (pane && !pane.getClientRects().length) return; // another course's tab is the one showing
      if (pane && pane.contains(document.activeElement)) document.activeElement.blur();
      clearAll();
      setMode(null);
    }, true);
  }

  async function fetchOfficial(courseId) {
    const semSel = document.getElementById("SemId");
    const semId = (semSel && semSel.value) || new URLSearchParams(location.search).get("semid");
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
      { duration: Math.min(480, 320 + full / 6), easing: "cubic-bezier(.4,0,.2,1)" }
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

    tables.forEach((table) => {
      const collapse = table.closest(".collapse");
      if (collapse && /Grand_Total/i.test(collapse.id)) { grandTable = table; return; }
      const r = fixCategory(table);
      if (!r) return;
      addSummary(table, r);
      cats.push(r);
      weight += r.weight; earned += r.earned; gradedWeight += r.gradedWeight;
      classEarned += r.classEarned; classWeight += r.classWeight;
      rawObt += r.rawObt; rawOut += r.rawOut; rawClass += r.rawClass; rawClassOut += r.rawClassOut;
    });
    const raw = weight === 0 && rawOut > 0; // no weightages anywhere in this course yet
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
    if (btn) {
      btn = makeToggle(btn, collapse, (o) => { try { localStorage.setItem("mwGrandOpen", o ? "1" : "0"); } catch (_) {} });
      const sum = raw
        ? `<b>${+rawObt.toFixed(2)}</b><span class="mw-of"> / ${+rawOut.toFixed(2)} marks</span>`
        : gradedWeight ? `<b>${fmt(earned)}</b><span class="mw-of"> / ${fmt(gradedWeight)}</span>` : `<span class="mw-of">No marks yet</span>`;
      btn.innerHTML = `<span class="mw-sec-name">Grand total</span><span class="mw-sum">${sum}</span>`;
      if (!raw && gradedWeight) addPct(btn, earned / gradedWeight);
      btn.closest(".card")?.classList.add("mw-grand");
    }

    const classAvg = classWeight ? (classEarned / classWeight) * gradedWeight : NaN;
    const pct = gradedWeight ? (earned / gradedWeight) * 100 : NaN;
    grandTable.classList.add("mw-hide");
    const stats = document.createElement("div");
    stats.className = "mw-stats" + (raw ? " mw-stats-raw" : "");
    const n2 = (v) => +v.toFixed(2);
    stats.innerHTML = raw ? `
      <div class="mw-stat mw-stat-main"><div class="mw-k">Your marks</div>
        <div class="mw-v">${n2(rawObt)}<span class="mw-of"> / ${n2(rawOut)}</span></div>
        <div class="mw-n">${((rawObt / rawOut) * 100).toFixed(1)}%</div></div>
      <div class="mw-stat"><div class="mw-k">Class average</div><div class="mw-v">${rawClassOut ? n2(rawClass) : "–"}</div>
        <div class="mw-n ${Math.abs(rawObt - rawClass) < 1 ? "" : rawObt >= rawClass ? "mw-up" : "mw-down"}">${rawClassOut ? (rawObt >= rawClass ? `You're ${n2(rawObt - rawClass)} above` : `You're ${n2(rawClass - rawObt)} below`) : "&nbsp;"}</div></div>
      <div class="mw-stat mw-note"><div class="mw-k">Weightage not set yet</div>
        <div class="mw-n">Your teacher hasn't entered weightages for this course, so these are raw marks added up. The weighted total will appear once they do.</div></div>` : `
      <div class="mw-stat mw-stat-main"><div class="mw-k">Your total</div>
        <div class="mw-v">${gradedWeight ? fmt(earned) : "–"}<span class="mw-of"> / ${fmt(gradedWeight)}</span></div>
        <div class="mw-n">${Number.isFinite(pct) ? pct.toFixed(1) + "% so far" : "No marks yet"}</div></div>
      <div class="mw-stat mw-avg"><div class="mw-k">Class average</div><div class="mw-v mw-c-avg">${fmt(classAvg) || "–"}</div><div class="mw-n">&nbsp;</div></div>
      <div class="mw-stat mw-minmax"><div class="mw-k">Class min / max</div><div class="mw-v"><span class="mw-c-min">–</span> / <span class="mw-c-max">–</span></div><div class="mw-n">&nbsp;</div></div>
      <div class="mw-stat"><div class="mw-k">Total weightage</div><div class="mw-v">${fmt(weight)}</div><div class="mw-n">&nbsp;</div></div>`;
    grandTable.parentElement.insertBefore(stats, grandTable);
    // What-If / Grade Planner: "Your total" shows the what-if or expected total, and goes back after.
    const main = stats.querySelector(".mw-stat-main"), mainHtml = main.innerHTML;
    const showWhatIf = (t) => {
      main.classList.toggle("mw-wi-total", !!t);
      if (!t) { main.innerHTML = mainHtml; return; }
      const f = (v) => (raw ? String(n2(v)) : fmt(v));
      const was = raw ? `${f(rawObt)} / ${f(rawOut)}` : gradedWeight ? `${fmt(earned)} / ${fmt(gradedWeight)}` : "no marks";
      if (t.plan) {
        const p = t.plan, off = Math.abs(p.totalW - 100) > 0.05;
        const note = p.blanks ? `type your expected marks below to see your grade` : off ? `weightages add up to ${n2(p.totalW)}, not 100` : `real so far: ${was}`;
        main.innerHTML = `<div class="mw-k">Expected total</div>
          <div class="mw-v mw-v-plan">${f(t.obt)}<span class="mw-of"> / ${n2(t.out)}</span>${p.grade ? `<span class="mw-grade" title="FAST absolute scale">${p.grade}</span>` : ""}</div>
          <div class="mw-n">${Number.isFinite(p.pct) ? p.pct.toFixed(1) + "% \u00b7 " : ""}${note}</div>`;
        return;
      }
      main.innerHTML = `<div class="mw-k">What-if total</div>
        <div class="mw-v">${f(t.obt)}<span class="mw-of"> / ${f(t.out)}</span></div>
        <div class="mw-n">${t.out ? ((t.obt / t.out) * 100).toFixed(1) + "% \u00b7 " : ""}real: ${was}</div>`;
    };
    try { buildWhatIf(stats, cats, raw, showWhatIf); } catch (e) { console.warn("[Marks Watcher] what-if", e); }
    const diffEl = stats.querySelector(".mw-avg .mw-n");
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
      if (!d || !(Number.isFinite(d.CLASS_MIN) || Number.isFinite(d.CLASS_MAX))) { if (mm) { mm.classList.add("mw-dim"); mm.querySelector(".mw-n").textContent = "Not published by FLEX yet"; } }
      if (!d) return;
      const set = (sel, v) => { if (Number.isFinite(v)) tbody.querySelector(sel).textContent = v.toFixed(2); };
      set(".mw-c-avg", d.CLASS_AVG);
      showDiff(d.CLASS_AVG);
      set(".mw-c-min", d.CLASS_MIN);
      set(".mw-c-max", d.CLASS_MAX);

    });
  }

  function run() {
    if (document.documentElement.dataset.mwMarks) return;
    document.documentElement.dataset.mwMarks = "1";
    // One broken course must not stop the rest, so each step is guarded.
    document.querySelectorAll("div.tab-pane[id]").forEach((pane) => {
      try { fixCourse(pane); } catch (e) { console.warn("[Marks Watcher]", pane.id, e); }
    });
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

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
})();
