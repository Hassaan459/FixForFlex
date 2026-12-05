// FixForFlex: course feedback form (/Student/FeedBackQuestions).
// Adds one line above the questions: "Answer all with: Strongly Agree · Agree · …".
// It only ticks radio buttons, as a starting point. You change the ones you feel differently
// about and press FLEX's own Submit yourself. Nothing is ever submitted from here.
//
// FLEX's real form hasn't been seen yet (feedback isn't open), so this doesn't rely on its class
// names: every group of radio buttons sharing a name is one question, and each option is matched
// by the text next to it (its <label>, the text beside it, or its value).
(() => {
  const OPTIONS = ["Strongly Agree", "Agree", "Uncertain", "Dissatisfied", "Strongly Disagree"];
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();

  // The visible text of one radio button's option.
  function optionText(r) {
    if (r.id) {
      const l = document.querySelector(`label[for="${CSS.escape(r.id)}"]`);
      if (l && norm(l.textContent)) return l.textContent;
    }
    const wrap = r.closest("label");
    if (wrap && norm(wrap.textContent)) return wrap.textContent;
    let n = r.nextSibling; // text right after the radio
    while (n && n.nodeType === 3 && !norm(n.textContent)) n = n.nextSibling;
    if (n && (n.nodeType === 3 || !n.querySelector?.('input[type="radio"]')) && norm(n.textContent)) return n.textContent;
    const p = r.parentElement; // a cell or span holding just this radio and its text
    if (p && p.querySelectorAll('input[type="radio"]').length === 1 && norm(p.textContent)) return p.textContent;
    const td = r.closest("td, th"); // a table with the answers as column headings
    const table = td && td.closest("table");
    if (table) {
      const head = table.querySelector("thead tr") || table.querySelector("tr");
      const th = head && head.children[td.cellIndex];
      if (th && th !== td && norm(th.textContent)) return th.textContent;
    }
    return r.value;
  }

  // Questions: radio groups (by name) that offer at least two of the five answers.
  function questions() {
    const groups = new Map();
    for (const r of document.querySelectorAll('input[type="radio"]')) {
      if (!r.name || r.disabled) continue;
      if (!groups.has(r.name)) groups.set(r.name, []);
      groups.get(r.name).push(r);
    }
    const known = new Set(OPTIONS.map(norm));
    return [...groups.values()].filter((g) => g.filter((r) => known.has(norm(optionText(r)))).length >= 2);
  }

  // Ticks `answer` in every question. Returns how many questions it answered.
  function fill(answer) {
    let n = 0;
    for (const group of questions()) {
      const radio = group.find((r) => norm(optionText(r)) === norm(answer));
      if (!radio) continue;
      if (!radio.checked) radio.click(); // a real click, so FLEX's own handlers see it
      radio.checked = true;
      n++;
    }
    return n;
  }

  // Styling hooks. FLEX's markup isn't known, so this tags what it finds instead of rebuilding it:
  // each question's own box gets .ff-q, each answer gets .ff-opt (a chip), or .ff-cell when the
  // answers are table columns. Nothing is moved except a bare "radio + text" pair, which is wrapped
  // in a <label> so the whole chip is clickable.
  function tag(qs) {
    document.documentElement.classList.add("ff-fb");
    for (const group of qs) {
      // The question's box: the smallest ancestor holding this group and no other group.
      let box = group[0].parentElement;
      while (box && box.parentElement && !group.every((r) => box.contains(r))) box = box.parentElement;
      if (box && /^(TD|TH)$/.test(box.tagName)) box = box.closest("tr");
      if (box && box.tagName === "TR" && box.closest("table")) box.closest("table").classList.add("ff-q-table");
      const only = box && [...box.querySelectorAll('input[type="radio"]')].every((x) => x.name === group[0].name);
      if (only && box !== document.body) {
        box.classList.add("ff-q");
        // The whole question (text + answers): FLEX's timeline item, else the box's parent.
        const item = box.closest(".m-list-timeline__item") || box.parentElement;
        if (item && item !== document.body) item.classList.add("ff-item");
      }

      for (const r of group) {
        if (r.dataset.ffOpt) continue;
        r.dataset.ffOpt = "1";
        const wrap = r.closest("label");
        if (wrap && wrap.querySelectorAll('input[type="radio"]').length === 1) {
          wrap.classList.add("ff-opt");
          // FLEX sets padding with an inline !important, which no stylesheet can override.
          wrap.style.removeProperty("padding");
          wrap.style.removeProperty("font-size");
          continue;
        }
        const td = r.closest("td, th");
        if (td && td.querySelectorAll('input[type="radio"]').length === 1) { td.classList.add("ff-cell"); continue; }
        let n = r.nextSibling;
        while (n && n.nodeType === 3 && !norm(n.textContent)) n = n.nextSibling;
        if (n && n.nodeType === 3 && !(r.id && document.querySelector(`label[for="${CSS.escape(r.id)}"]`))) {
          const l = document.createElement("label");
          l.className = "ff-opt";
          r.before(l);
          l.append(r, n);
          continue;
        }
        if (r.id) {
          const l = document.querySelector(`label[for="${CSS.escape(r.id)}"]`);
          if (l) { l.classList.add("ff-opt-for"); continue; }
        }
      }
    }
  }

  function addBar() {
    if (document.querySelector(".ff-fill")) return true;
    const qs = questions();
    if (!qs.length) return false;
    tag(qs);
    const first = qs[0][0];
    const host = first.closest(".m-portlet__body") || first.form || first.parentElement;

    const bar = document.createElement("div");
    bar.className = "ff-fill";
    const head = document.createElement("div");
    head.className = "ff-fill-head";
    const label = document.createElement("span");
    label.className = "ff-fill-label";
    label.textContent = "Answer all with";
    const count = document.createElement("span");
    count.className = "ff-fill-count";
    head.append(label, count);
    bar.appendChild(head);
    const update = () => {
      const all = questions();
      const done = all.filter((g) => g.some((r) => r.checked)).length;
      count.textContent = `${done} of ${all.length} answered`;
      count.classList.toggle("is-done", done === all.length);
    };
    const row = document.createElement("div");
    row.className = "ff-fill-row";
    bar.appendChild(row);
    const note = document.createElement("span");
    note.className = "ff-fill-note";

    for (const opt of OPTIONS) {
      const b = document.createElement("button");
      b.type = "button"; // never submits the form
      b.className = "ff-fill-btn";
      b.textContent = opt;
      b.addEventListener("click", () => {
        const n = fill(opt);
        bar.querySelectorAll(".ff-fill-btn").forEach((x) => x.classList.toggle("is-on", x === b));
        note.textContent = n
          ? `${n} ${n === 1 ? "question" : "questions"} set to ${opt}.`
          : `No question on this form has "${opt}" as an answer.`;
        update();
      });
      row.appendChild(b);
    }
    bar.appendChild(note);
    host.insertBefore(bar, host.firstChild);
    document.addEventListener("change", (e) => { if (e.target && e.target.type === "radio") update(); });
    update();
    return true;
  }

  // The form can arrive a moment after load.
  if (!addBar()) {
    const mo = new MutationObserver(() => { if (addBar()) mo.disconnect(); });
    mo.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => mo.disconnect(), 15000);
  }

  // The toolbar popup can ask for the same thing.
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg && msg.type === "feedback-status") reply({ questions: questions().length, options: OPTIONS });
    if (msg && msg.type === "feedback-fill") {
      const btn = [...document.querySelectorAll(".ff-fill-btn")].find((b) => b.textContent === msg.answer);
      if (btn) btn.click(); else fill(msg.answer);
      reply({ filled: true });
    }
  });
})();
