// FixForFlex: PLO Report page (/Student/StudentPloRpt).
// Keeps FLEX's own table layout (semester, course, CLO rows and the PLO matrix). FLEX hard-codes
// border widths with inline !important (which no stylesheet can override) and paints the totals
// rows bright blue, so this removes those inline styles and tags the cells by role for plo.css.
(() => {
  "use strict";

  function run() {
    const t = document.querySelector("#GridHtmlp table.sum_table");
    if (!t || t.classList.contains("mw-plo-t")) return;
    t.classList.add("mw-plo-t");

    t.querySelectorAll("tr, th, td").forEach((n) => n.removeAttribute("style"));

    const head = t.tHead && t.tHead.rows;
    if (head && head[0]) head[0].classList.add("mw-plo-title");
    if (head && head[2]) [...head[2].cells].forEach((th, i) => th.classList.add(i < 3 ? "mw-plo-d" : "mw-plo-p"));

    let startNext = false;
    for (const tr of t.tBodies[0] ? t.tBodies[0].rows : []) {
      const c = [...tr.cells];
      if (!c.length) continue;
      if (c.length === 1 && c[0].rowSpan > 1) {
        c[0].classList.add("mw-plo-sem");
        tr.classList.add("mw-plo-semrow");
      } else if (c.length === 2 && c[0].rowSpan > 1) {
        c[0].classList.add("mw-plo-code");
        c[1].classList.add("mw-plo-name");
        tr.classList.add("mw-plo-course");
        startNext = true;
      } else if (c[0].colSpan > 1) {
        tr.classList.add("mw-plo-total");
        c[0].classList.add("mw-plo-lbl");
      } else if (c.length >= 14) {
        c[0].classList.add("mw-plo-lbl");
        if (/^LLO/i.test(c[0].textContent.trim())) tr.classList.add("mw-plo-lab");
        c.slice(1, 4).forEach((td) => td.classList.add("mw-plo-d"));
        c.slice(4).forEach((td) => td.classList.add("mw-plo-p"));
        c.slice(1).forEach((td) => { if (td.textContent.trim()) td.classList.add("mw-plo-has"); });
        if (startNext) tr.classList.add("mw-plo-first");
        startNext = false;
      }
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
})();
