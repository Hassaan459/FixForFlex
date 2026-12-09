// FixForFlex: builds page content from FixForFlex's own HTML snippets (fixed markup plus numbers it
// worked out) with DOMParser instead of assigning innerHTML. The result is the same nodes; scripts
// never run either way. Loaded before the other page scripts (see registry.js) and by ui/summary.html.
(() => {
  // Elements whose children only parse correctly inside their own parent (rows in a table, options in a select).
  const CONTEXT = {
    TABLE: ["table"], TBODY: ["table", "tbody"], THEAD: ["table", "thead"], TFOOT: ["table", "tfoot"],
    TR: ["table", "tbody", "tr"], SELECT: ["select"], DATALIST: ["datalist"], OPTGROUP: ["select", "optgroup"],
  };
  function parse(html, tag) {
    const path = CONTEXT[tag] || [];
    const open = path.map((t) => `<${t}>`).join("");
    const doc = new DOMParser().parseFromString(`<!doctype html><body>${open}${String(html)}`, "text/html");
    let host = doc.body;
    for (const t of path) host = host.querySelector(`:scope > ${t}`) || host;
    return [...host.childNodes];
  }
  // Options moved in from the parsed copy don't keep the right selection (Chrome ends up on the last one),
  // so a select is set again: the option marked "selected", else the first, as innerHTML would.
  const reselect = (sel) => {
    if (!sel || sel.tagName !== "SELECT" || sel.multiple) return;
    const i = [...sel.options].findIndex((o) => o.defaultSelected);
    sel.selectedIndex = i < 0 ? (sel.options.length ? 0 : -1) : i;
  };
  // Same as el.innerHTML = html
  globalThis.ffxSetHTML = (el, html) => { el.replaceChildren(...parse(html, el.tagName)); reselect(el); };
  // Same as el.insertAdjacentHTML(where, html)
  globalThis.ffxInsertHTML = (el, where, html) => {
    const outside = where === "beforebegin" || where === "afterend";
    const nodes = parse(html, outside ? (el.parentElement ? el.parentElement.tagName : "BODY") : el.tagName);
    if (where === "beforebegin") el.before(...nodes);
    else if (where === "afterbegin") el.prepend(...nodes);
    else if (where === "beforeend") el.append(...nodes);
    else el.after(...nodes);
    reselect(outside ? el.parentElement : el);
  };
})();
