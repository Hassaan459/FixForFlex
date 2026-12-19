// Settings live in chrome.storage.local, set from the toolbar popup (ui/popup.html):
//   flexRoll, flexPass   FLEX sign-in, used only to sign in again when the session has expired
//   watchEnabled         background marks checks on/off (off until the user turns it on)
//   watchEvery           minutes between checks (owner only; everyone else checks every 30 minutes)
//   enabled              FixForFlex on/off (on unless switched off); off leaves FLEX untouched
const DEFAULTS = { watchEnabled: false, watchEvery: 30 };
// Chrome runs this file as a service worker; Firefox loads content/registry.js before it instead.
if (typeof importScripts === "function") importScripts("content/registry.js");
const MANIFEST = chrome.runtime.getManifest();
const IS_FIREFOX = !!MANIFEST.browser_specific_settings;
// Copies installed from the Chrome Web Store or Firefox Add-ons are updated by the store, so
// only a copy loaded from the GitHub zip looks for new versions itself (see checkForUpdate).
const SELF_UPDATING = !MANIFEST.update_url && !IS_FIREFOX;
// Where a message came from. Firefox may leave sender.origin out, so fall back to sender.url.
function senderOrigin(sender) {
  if (sender.origin) return sender.origin;
  try { return new URL(sender.url).origin; } catch (_) { return ""; }
}

// ---- On/off ----
const isEnabled = async () => (await chrome.storage.local.get("enabled")).enabled !== false;

// FLEX's page scripts and styles are registered only while FixForFlex is on.
async function syncContentScripts() {
  try { await chrome.scripting.unregisterContentScripts(); } catch (_) {}
  if (await isEnabled()) await chrome.scripting.registerContentScripts(FFX_CONTENT_SCRIPTS);
}

async function reloadFlexTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: "https://flexstudent.nu.edu.pk/*" });
    for (const t of tabs) chrome.tabs.reload(t.id);
  } catch (_) {}
}
const STANDARD_EVERY = 30;
// The developer's own roll number, hashed, so only that copy can change the interval.
const OWNER_HASH = "c2f8eeb78c0a0b1a25d9640795f5782d2986cc132eef84574d90688173739706";
async function isOwner(roll) {
  const norm = String(roll || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!norm) return false;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(norm));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("") === OWNER_HASH;
}
async function settings() {
  const st = await chrome.storage.local.get(["flexRoll", "flexPass", "watchEnabled", "watchEvery"]);
  return { ...DEFAULTS, ...Object.fromEntries(Object.entries(st).filter(([, v]) => v !== undefined)) };
}

// FLEX marks page. The semester (?semid=…) is worked out automatically, see currentSemId().
const MARKS_PAGE = "https://flexstudent.nu.edu.pk/Student/StudentMarks";
const SEM_RECHECK_HOURS = 6; // how often to look again for a new semester
const LOGIN_URL = "https://flexstudent.nu.edu.pk/Login";

const ICON = "icons/icon128.png";

let busy = false;

function notify(title, message) {
  chrome.notifications.create(String(Date.now()), {
    type: "basic",
    iconUrl: ICON,
    title,
    message: message.slice(0, 400),
    priority: 2,
    ...(IS_FIREFOX ? {} : { requireInteraction: true }), // Firefox doesn't support it
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Splits the page into one block per course tab, using the tab-pane id (e.g. "CL2001").
function splitByCourse(html) {
  const re = /<div class="tab-pane[^"]*"\s+id="([^"]+)"/g;
  const starts = [];
  let m;
  while ((m = re.exec(html))) starts.push({ id: m[1], contentStart: re.lastIndex });

  const courses = [];
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1].contentStart : html.length;
    const block = html.slice(starts[i].contentStart, end);
    const h5 = block.match(/<h5[^>]*>([\s\S]*?)<\/h5>/);
    const title = h5 ? h5[1].replace(/<[^>]*>/g, "").trim() : starts[i].id;
    courses.push({ code: starts[i].id, title, block });
  }
  return courses;
}

// For each course, finds every marks table and labels its rows with the course code
// and the nearest heading/link above the table (e.g. "Lab Work", "Quiz").
function extractRows(html) {
  const courses = splitByCourse(html);
  const rows = [];

  for (const course of courses) {
    const tables = [...course.block.matchAll(/<table[^>]*sum_table[^>]*>[\s\S]*?<\/table>/g)];
    tables.forEach((tm, idx) => {
      const tableHtml = tm[0];
      const before = course.block.slice(Math.max(0, tm.index - 1200), tm.index);
      const targets = [...before.matchAll(/data-target="#([^"]+)"/g)];

      let category;
      if (targets.length) {
        const raw = targets[targets.length - 1][1]; // e.g. "CL2001-Lab_Work"
        category = raw
          .replace(new RegExp("^" + course.code + "-"), "")
          .replace(/_/g, " ")
          .trim();
      } else {
        category = `Section ${idx + 1}`;
      }

      const cellsOf = (row) => (row.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map((c) =>
        c.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
      );
      // Only your own marks count (weightage, obtained, out of), as with the "New" dots on the Marks
      // page: a class average or min/max moving because classmates got marked is not a change for you.
      const head = cellsOf((tableHtml.match(/<thead[\s\S]*?<\/thead>/) || [""])[0]).map((h) => h.toLowerCase());
      const own = [head.findIndex((h) => /weight/.test(h)), head.findIndex((h) => /obtain/.test(h)), head.findIndex((h) => /^total/.test(h))];
      const bodyRows = tableHtml.match(/<tr class="calculationrow"[\s\S]*?<\/tr>/g) || [];
      bodyRows.forEach((row) => {
        const cells = cellsOf(row);
        if (!cells.length) return;
        const itemNo = cells[0];
        rows.push({
          key: `${course.code}|${category}|${itemNo}`,
          course: course.code,
          category,
          itemNo,
          text: own[1] >= 0 ? [itemNo, ...own.map((i) => (i >= 0 ? cells[i] || "" : ""))].join(" | ") : cells.join(" | "),
        });
      });
    });
  }
  return rows;
}

// ---- Current semester ----
// FLEX semester ids look like 20263: the year, then 1 = Spring, 2 = Summer, 3 = Fall.
function semName(id) {
  const m = /^(\d{4})(\d)$/.exec(String(id || ""));
  if (!m) return `semester ${id}`;
  return `${{ 1: "Spring", 2: "Summer", 3: "Fall" }[m[2]] || "Semester"} ${m[1]}`;
}

// Finds the current semester id in a FLEX page. FLEX's own sidebar links carry it
// (".../StudentMarks?semid=20263"), and the marks page's SemId dropdown has it selected.
function findSemId(html) {
  const link = html.match(/StudentMarks\?semid=(\d{5})/i);
  if (link) return link[1];
  const sel = html.match(/<select[^>]*id="SemId"[^>]*>([\s\S]*?)<\/select>/i);
  if (sel) {
    const opts = [...sel[1].matchAll(/<option([^>]*)>/gi)].map((o) => o[1]);
    const picked = opts.find((a) => /\bselected\b/i.test(a)) || opts.find((a) => /value="\d{5}"/.test(a));
    const v = picked && picked.match(/value="(\d{5})"/);
    if (v) return v[1];
  }
  const any = html.match(/[?&]semid=(\d{5})/i);
  return any ? any[1] : null;
}

// Returns the semester to watch. Looks it up on FLEX at most every SEM_RECHECK_HOURS
// (or when forced), and otherwise reuses the last one found. Returns null if it has never
// been found, in which case the marks page is fetched without ?semid and FLEX shows its default.
async function currentSemId(force = false) {
  const { semId, semCheckedAt } = await chrome.storage.local.get(["semId", "semCheckedAt"]);
  const fresh = semId && semCheckedAt && Date.now() - semCheckedAt < SEM_RECHECK_HOURS * 3600e3;
  if (fresh && !force) return semId;
  try {
    const res = await fetch(MARKS_PAGE, { credentials: "include", cache: "no-store" });
    if (!res.ok || /login/i.test(res.url)) return semId || null; // signed out: keep the last one
    const found = findSemId(await res.text());
    if (found) {
      await chrome.storage.local.set({ semId: found, semCheckedAt: Date.now() });
      return found;
    }
  } catch (_) {}
  return semId || null;
}

async function fetchRows(forceSem = false) {
  const semId = await currentSemId(forceSem);
  const url = semId ? `${MARKS_PAGE}?semid=${semId}` : MARKS_PAGE;
  const res = await fetch(url, { credentials: "include", cache: "no-store" });
  // Redirected to the sign-in page = really signed out. A 5xx / Cloudflare / odd page is the
  // server's problem and must not be taken as "signed out" (that triggered pointless sign-ins).
  const signedOut = /\/login/i.test(res.url);
  const html = signedOut ? "" : await res.text();
  const rows = extractRows(html);
  // A brand-new semester can have no marks yet, so the SemId dropdown also counts as "page read fine".
  const ok = res.ok && !signedOut && (rows.length > 0 || /id="SemId"/i.test(html));
  return { ok, signedOut, status: res.status, rows, semId: semId || findSemId(html) };
}

const ROWS_V = 2; // format of the saved rows (2: own marks only)
function diffRows(oldRows, newRows) {
  const oldMap = new Map(oldRows.map((r) => [r.key, r]));
  const newMap = new Map(newRows.map((r) => [r.key, r]));
  const changedCourses = new Set();
  const details = [];

  for (const [key, row] of newMap) {
    const prev = oldMap.get(key);
    if (!prev) {
      changedCourses.add(row.course);
      details.push(`${row.course} — ${row.category} ${row.itemNo}: new entry`);
    } else if (prev.text !== row.text) {
      changedCourses.add(row.course);
      details.push(`${row.course} — ${row.category} ${row.itemNo}: updated`);
    }
  }
  for (const [key, row] of oldMap) {
    if (!newMap.has(key)) {
      changedCourses.add(row.course);
      details.push(`${row.course} — ${row.category} ${row.itemNo}: removed`);
    }
  }
  return { changedCourses: [...changedCourses], details };
}

// ---- Signing in again ----
// FLEX's sign-in page has a Cloudflare check, so the form has to be filled in a real page.
// That page is opened out of sight: first as a frame inside an offscreen document (never shown),
// then, if that doesn't work, in a minimized window. content/autologin.js fills the form; it only
// gets the roll number and password from here while a sign-in is in progress, for the page we opened.
// Only when the user pressed "Check now" and both hidden tries failed is a small window shown,
// so they can click Sign In themselves.
const OFFSCREEN_PAGE = "offscreen/signin.html";
const FRAME_RULE_ID = 4101;
let pending = null; // { kind: "offscreen" | "tab", tabId, ready, roll, pass, resolve }

// Starts listening for the sign-in page before it is opened, so its first message isn't missed.
// For a window, the tab id is filled in once the window exists (see setTab).
function expectSignIn(kind, roll, pass, inTab = kind === "tab") {
  let setTab;
  const ready = inTab ? new Promise((r) => { setTab = r; }) : Promise.resolve();
  let resolve;
  const reported = new Promise((r) => { resolve = r; });
  pending = { kind, tabId: null, ready, roll, pass, resolve };
  const p = pending;
  reported.p = p; // p.latest always holds the newest report (a rejection can follow "submitted")
  return { reported, setTab: (id) => { p.tabId = id; setTab(id); } };
}

// Only the address FLEX ends up at matters, so the page itself isn't downloaded: the answer is
// known as soon as the headers arrive. true: signed in. false: FLEX sent us to its sign-in page.
// null: no clear answer (network error, or FLEX/Cloudflare answered with an error page), which
// must never be taken as "signed out", or a working session gets a needless sign-in.
let lastSignedIn = null; // { at, promise }: the latest check, reused briefly by the sign-in page
function signedIn() {
  const promise = (async () => {
    try {
      const res = await fetch(MARKS_PAGE, { credentials: "include", cache: "no-store" });
      const out = /login/i.test(res.url) ? false : res.ok ? true : null;
      try { res.body && res.body.cancel(); } catch (_) {}
      return out;
    } catch (_) { return null; }
  })();
  lastSignedIn = { at: Date.now(), promise };
  return promise;
}
// Reuses a "signed out" answer from the last few seconds (or a check still running); a
// "signed in" one is always asked again, so a stale yes never stops a sign-in.
async function signedInRecently(ms = 8000) {
  if (lastSignedIn && Date.now() - lastSignedIn.at < ms && (await lastSignedIn.promise) === false) return false;
  return signedIn();
}

// Waits for autologin.js to report back, then for FLEX to accept the sign-in.
// Returns "ok", "check-not-passed", "form-not-found" or "timeout".
// With waitForUser (the visible window), it keeps waiting for the user to click Sign In themselves.
async function runSignIn(reported, seconds, waitForUser = false) {
  const deadline = Date.now() + seconds * 1000;
  let result = null;
  while (Date.now() < deadline) {
    await sleep(waitForUser ? 4000 : 2000);
    result = reported.p.latest || null;
    if (result && result !== "submitted" && !waitForUser) return result;
    if ((result === "submitted" || waitForUser) && (await signedIn())) return "ok";
    await chrome.storage.local.get("lastCheck"); // keeps the service worker awake meanwhile
  }
  return (await signedIn()) ? "ok" : "timeout";
}

// Lets the FLEX sign-in page load inside the offscreen document: FLEX forbids being framed,
// so for frames that don't belong to any tab (only the offscreen one) those headers are dropped.
async function allowFraming(on) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [FRAME_RULE_ID],
    addRules: on ? [{
      id: FRAME_RULE_ID,
      priority: 1,
      action: {
        type: "modifyHeaders",
        responseHeaders: [
          { header: "x-frame-options", operation: "remove" },
          { header: "content-security-policy", operation: "remove" },
        ],
      },
      condition: {
        requestDomains: ["flexstudent.nu.edu.pk"],
        resourceTypes: ["sub_frame"],
        tabIds: [chrome.tabs.TAB_ID_NONE],
      },
    }] : [],
  });
}

async function closeOffscreen() {
  try { await chrome.offscreen.closeDocument(); } catch (_) {}
}

async function signInOffscreen(roll, pass) {
  if (!chrome.offscreen) return "unsupported";
  try {
    await closeOffscreen(); // only one offscreen document at a time; start from a fresh page
    await allowFraming(true);
    const { reported } = expectSignIn("offscreen", roll, pass);
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PAGE,
      reasons: ["IFRAME_SCRIPTING"],
      justification: "Signs in to FLEX again in the background when the session has expired.",
    });
    return await runSignIn(reported, 50);
  } catch (_) {
    return "error";
  } finally {
    pending = null;
    await closeOffscreen();
    try { await allowFraming(false); } catch (_) {}
  }
}

async function signInWindow(roll, pass, minimized) {
  let win;
  const { reported, setTab } = expectSignIn("tab", roll, pass);
  try {
    win = await chrome.windows.create(minimized
      ? { url: LOGIN_URL + "?ffx=1", type: "popup", state: "minimized" }
      : { url: LOGIN_URL + "?ffx=1", type: "popup", focused: true, width: 420, height: 560, left: 20, top: 20 });
  } catch (_) { pending = null; return "error"; }
  try {
    setTab(win.tabs[0].id);
    if (minimized) return await runSignIn(reported, 50);
    notify("FixForFlex", "Flex sign-in needs a manual click. Click Sign In in the Flex window.");
    return await runSignIn(reported, 180, true);
  } finally {
    pending = null;
    try { await chrome.windows.remove(win.id); } catch (_) {}
  }
}

// Returns "ok", or why it failed ("check-not-passed" means the Cloudflare check, not the password).
async function autoLogin(roll, pass, manual) {
  // A popup Save check (validateSignIn) is using the offscreen document: let it finish first.
  for (let i = 0; i < 60 && pending && pending.kind === "validate"; i++) await sleep(1000);
  let r = await signInOffscreen(roll, pass);
  if (r === "ok" || r === "rejected") return r; // never resubmit a password FLEX already refused
  const r2 = await signInWindow(roll, pass, true);
  if (r2 === "ok") return r2;
  if (r2 !== "error") r = r2;
  if (manual) return signInWindow(roll, pass, false);
  return r;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || !pending || (msg.type !== "autologin-ready" && msg.type !== "autologin-result")) return;
  const p = pending;
  if (senderOrigin(sender) !== "https://flexstudent.nu.edu.pk") return;
  p.ready.then(() => {
    const ours = p === pending && (p.tabId === null
      ? !sender.tab // only the offscreen frame has no tab
      : sender.tab && sender.tab.id === p.tabId && sender.frameId === 0);
    if (!ours) return reply(null);
    if (p.kind === "validate") return validateMessage(p, msg, reply);
    if (msg.type === "autologin-ready") {
      // Second time the sign-in page shows up = FLEX sent us back after Sign In. Don't submit again
      // (a wrong password would be retried on every reload); let the page report why.
      if (p.served) return reply({ checkDone: true });
      p.served = true;
      reply({ roll: p.roll, pass: p.pass });
    } else { p.latest = msg.result; p.resolve(msg.result); reply(null); }
  });
  return true; // replies after the window's tab id is known
});

// ---- Checking a sign-in before the popup saves it ----
// The popup's Save signs in once with the typed roll number and password, but never in your own
// FLEX session: offscreen/check.html opens FLEX's sign-in page in a credentialless frame, which
// starts with no cookies and keeps its own until it is closed. So whatever happens there (a wrong
// password, someone else's account, FLEX ending the session when its sign-in page loads) stays in
// that frame, and the session in your tabs is never sent or replaced.
// Firefox has neither offscreen documents nor credentialless frames, so there the sign-in page is
// opened in a throwaway container instead: a separate cookie jar, just as isolated. It is shown in a
// minimized window (as Firefox's background sign-in already is), and the container and its cookies
// are deleted afterwards. Needs the "contextualIdentities" and "cookies" permissions (Firefox build only).
// Results: "ok" (saved), "rejected" (FLEX said no), "check-not-passed" (Cloudflare), "timeout",
// "unsupported" (this browser can't isolate the check, so nothing was tried), "busy", "error".
const CHECK_CONTAINER = "FixForFlex sign-in check";
const checkTabs = new Set(); // tabs of the container check: their FLEX pages must not count as your session
let checkEndedAt = 0;
// A message from the check's page (the offscreen frame, or the container tab), including the moments
// just after it finished, while its page may still be talking.
const fromCheck = (sender) => sender.tab
  ? checkTabs.has(sender.tab.id)
  : (pending && pending.kind === "validate") || Date.now() - checkEndedAt < 5000;

async function removeCheckContainer(storeId) {
  try {
    for (const c of await chrome.cookies.getAll({ storeId })) {
      const host = c.domain.replace(/^\./, "");
      await chrome.cookies.remove({ storeId, name: c.name, url: `http${c.secure ? "s" : ""}://${host}${c.path}`,
        ...(c.firstPartyDomain !== undefined ? { firstPartyDomain: c.firstPartyDomain } : {}),
        ...(c.partitionKey ? { partitionKey: c.partitionKey } : {}) }).catch(() => {});
    }
  } catch (_) {}
  try { await chrome.contextualIdentities.remove(storeId); } catch (_) {}
}
async function openCheckContainer() {
  try {
    // One left over from a check that was cut short (browser closed meanwhile): clear it out first.
    for (const c of (await chrome.contextualIdentities.query({ name: CHECK_CONTAINER })) || []) await removeCheckContainer(c.cookieStoreId);
    const c = await chrome.contextualIdentities.create({ name: CHECK_CONTAINER, color: "toolbar", icon: "fence" });
    return c && c.cookieStoreId;
  } catch (_) { return null; } // containers unavailable
}

async function validateSignIn(roll, pass) {
  const inContainer = !chrome.offscreen && !!chrome.contextualIdentities && !!chrome.cookies;
  if (!chrome.offscreen && !inContainer) return { result: "unsupported" };
  if (pending) return { result: "busy" }; // a background sign-in is running right now
  const { reported, setTab } = expectSignIn("validate", roll, pass, inContainer); // claims the offscreen document
  const p = pending;
  let win = null, store = null;
  try {
    // Already known to work: the roll number and password you last signed in to FLEX with.
    const st = await chrome.storage.local.get(["mwRememberRoll", "mwRememberPass"]);
    const norm = (r) => String(r || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (st.mwRememberPass && norm(st.mwRememberRoll) === norm(roll) && st.mwRememberPass === pass) return { result: "ok" };
    if (inContainer) {
      store = await openCheckContainer();
      if (!store) return { result: "unsupported" };
      // "?ffx=check" keeps the address off the home-page redirect (syncHomeRule).
      win = await chrome.windows.create({ url: LOGIN_URL + "?ffx=check", type: "popup", state: "minimized", cookieStoreId: store });
      win.tabs.forEach((t) => checkTabs.add(t.id));
      setTab(win.tabs[0].id);
    } else {
      await closeOffscreen();
      await allowFraming(true);
      await chrome.offscreen.createDocument({
        url: "offscreen/check.html",
        reasons: ["IFRAME_SCRIPTING"],
        justification: "Checks a FLEX roll number and password in an isolated frame before saving them.",
      });
    }
    let timer;
    const out = await Promise.race([reported, new Promise((r) => { timer = setTimeout(() => r("timeout"), 45000); })]);
    clearTimeout(timer);
    return { result: out, message: p.message || "" };
  } catch (_) {
    return { result: "error" };
  } finally {
    if (pending === p) pending = null;
    checkEndedAt = Date.now();
    if (inContainer) {
      if (win) {
        try { await chrome.windows.remove(win.id); } catch (_) {}
        const ids = win.tabs.map((t) => t.id);
        setTimeout(() => ids.forEach((id) => checkTabs.delete(id)), 5000);
      }
      if (store) await removeCheckContainer(store);
    } else {
      await closeOffscreen();
      try { await allowFraming(false); } catch (_) {}
    }
  }
}

// Messages from content/autologin.js in the check frame. The first sign-in page gets the roll
// number and password; if the sign-in page comes back after Sign In, FLEX turned them down.
function validateMessage(p, msg, reply) {
  if (msg.type === "autologin-ready") {
    if (!p.served) { p.served = true; return reply({ roll: p.roll, pass: p.pass, check: true }); }
    return reply({ checkDone: true }); // back on the sign-in page: autologin.js reports why
  }
  if (msg.type === "autologin-result") {
    if (msg.result !== "submitted") { p.message = String(msg.message || "").slice(0, 200); p.resolve(msg.result); }
    return reply(null);
  }
  if (msg.type === "autologin-landed" && p.served) {
    // Left the sign-in page after Sign In. A Cloudflare page isn't an answer; keep waiting.
    if (msg.state === "signed-in") p.resolve("ok");
    else if (msg.state === "other") p.resolve("unclear");
  }
  reply(null);
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || sender.id !== chrome.runtime.id) return;
  // offscreen/check.js: this browser can't make a credentialless frame, so nothing was loaded.
  if (msg.type === "validate-frame") {
    if (pending && pending.kind === "validate" && !msg.ok) pending.resolve("unsupported");
    return;
  }
  if (msg.type === "autologin-landed") {
    if (!pending || pending.kind !== "validate") return;
    if (pending.tabId === null ? sender.tab : !(sender.tab && sender.tab.id === pending.tabId)) return;
    if (senderOrigin(sender) !== "https://flexstudent.nu.edu.pk") return;
    validateMessage(pending, msg, () => {});
    return;
  }
  if (msg.type !== "validate-login" || !String(sender.url || "").startsWith(chrome.runtime.getURL("ui/popup.html"))) return; // the toolbar popup only
  (async () => {
    const roll = String(msg.roll || "").trim().toUpperCase();
    const pass = String(msg.pass || "");
    if (!roll || !pass) return reply({ result: "error" });
    // "Save without checking" (offered only when the check couldn't run) skips the check.
    const res = msg.force ? { result: "saved-unchecked" } : await validateSignIn(roll, pass);
    // Saved here, not in the popup, so it still happens if the popup was closed meanwhile.
    if (res.result === "ok" || msg.force) {
      const set = { flexRoll: roll, flexPass: pass };
      if (msg.watchEvery) set.watchEvery = Number(msg.watchEvery) || 30;
      if (res.result === "ok") set.loginBlocked = false;
      await chrome.storage.local.set(set);
    }
    reply(res);
  })().catch(() => reply({ result: "error" }));
  return true;
});

// Remembers how the last check went, for the popup.
const setStatus = (status) => chrome.storage.local.set({ lastCheck: { at: Date.now(), status } });

async function check(manual = false) {
  if (busy) return;
  busy = true;
  try {
    if (!(await isEnabled())) return;
    const cfg = await settings();
    if (!manual && !cfg.watchEnabled) return;
    let { ok, signedOut, rows, semId } = await fetchRows();

    if (!ok && !signedOut) {
      // FLEX answered, but with an error (5xx, Cloudflare page, network hiccup): not a sign-in problem.
      await setStatus("server-error");
      if (manual) notify("FixForFlex", "FLEX is having problems right now (not your password). Try again later.");
      return;
    }
    if (!ok) {
      // No sign-in saved in the popup: use the one kept by Remember me on FLEX's sign-in page.
      if (!cfg.flexRoll || !cfg.flexPass) {
        const kept = await rememberedSignIn();
        if (kept) { cfg.flexRoll = kept.roll; cfg.flexPass = kept.pass; }
      }
      if (!cfg.flexRoll || !cfg.flexPass) {
        await setStatus("signed-out");
        if (manual) notify("FixForFlex", "Sign in to FLEX, or save your sign-in in the FixForFlex popup, then try again.");
        return;
      }
      const { loginBlocked } = await chrome.storage.local.get("loginBlocked");
      if (loginBlocked && !manual) { await setStatus("login-failed"); return; }
      if (!manual && (await userOnFlex())) { await setStatus("signed-out"); return; } // try again next time

      const login = await autoLogin(cfg.flexRoll, cfg.flexPass, manual);
      if (login !== "ok") {
        if (login === "rejected") {
          // Only a clear "no" from FLEX counts as a wrong password and stops further tries.
          await chrome.storage.local.set({ loginBlocked: true });
          await setStatus("login-failed");
          notify("FixForFlex: sign-in failed", "FLEX didn't accept your roll number and password. Fix them in the FixForFlex popup, then press Check now.");
        } else if (login === "check-not-passed") {
          await chrome.storage.local.set({ loginBlocked: true });
          await setStatus("check-failed");
          notify("FixForFlex: sign-in failed", "FLEX's Cloudflare check didn't pass in the background. Press Check now in the FixForFlex popup to sign in.");
        } else {
          // timeout / error / form-not-found / unsupported: FLEX or the network, not the password.
          // Not blocked, so the next scheduled check simply tries again.
          await setStatus("server-error");
          notify("FixForFlex: couldn't reach FLEX sign-in", "FLEX didn't respond properly (this isn't a wrong password). Will try again at the next check.");
        }
        return;
      }
      await chrome.storage.local.set({ loginBlocked: false });
      ({ ok, rows, semId } = await fetchRows(true)); // just signed in: look the semester up again
      if (!ok) {
        await setStatus("error");
        notify("FixForFlex", "Signed in, but could not read the marks page.");
        return;
      }
    } else {
      await chrome.storage.local.set({ loginBlocked: false });
    }

    await setStatus("ok");
    const { rows: old, rowsSemId, rowsV } = await chrome.storage.local.get(["rows", "rowsSemId", "rowsV"]);
    const sameSem = !semId || !rowsSemId || semId === rowsSemId;
    // FLEX sometimes sends the page without its marks: don't report every item as "removed".
    if (!rows.length && old && old.length && sameSem) { if (manual) notify("FixForFlex", "FLEX sent the marks page without any marks. Try again in a bit."); return; }
    await chrome.storage.local.set({ rows, rowsSemId: semId || rowsSemId || null, rowsV: ROWS_V });
    // Saved by an older copy in another format: start again quietly instead of reporting every item.
    if (old && rowsV !== ROWS_V && sameSem) { if (manual) notify("FixForFlex", "Checked just now. No changes."); return; }

    const courseCount = new Set(rows.map((r) => r.course)).size;
    if (!old) {
      notify("FixForFlex", `Started watching ${semId ? semName(semId) : "this semester"}. Tracking ${rows.length} items across ${courseCount} courses.`);
      return;
    }
    // New semester: start fresh instead of reporting every old course as "removed".
    if (semId && rowsSemId && semId !== rowsSemId) {
      notify("FixForFlex", `Now watching ${semName(semId)}. Tracking ${rows.length} items across ${courseCount} courses.`);
      return;
    }

    const { changedCourses, details } = diffRows(old, rows);
    if (details.length) {
      notify(`Marks updated: ${changedCourses.join(", ")}`, details.slice(0, 5).join("\n"));
    } else if (manual) {
      notify("FixForFlex", "Checked just now. No changes.");
    }
  } catch (e) {
    await setStatus("error");
    if (manual) notify("FixForFlex", "Check failed: " + e.message);
  } finally {
    busy = false;
  }
}

// ---- Remember me: staying signed in ----
// FLEX's own "Remember me" only pre-fills the roll number; the sign-in itself is a server session
// that FLEX ends after a stretch with no page loads (it was gone ~30 minutes after signing in).
// When you sign in on FLEX with Remember me ticked, content/login.js keeps that roll number and
// password (mwRememberRoll, mwRememberPass), separate from the popup's notification sign-in.
// Every KEEPALIVE_MINUTES while Chrome is open, FixForFlex asks FLEX for a page (headers only),
// which counts as activity and keeps the session going. That needs no password, so it runs for
// anyone who signed in on FLEX, Remember me or not, until FLEX says the session is gone (mwAlive).
// With Remember me's password kept, FixForFlex also:
//  - signs in again out of sight if the session has ended anyway (Chrome closed, PC asleep);
//  - signs you in on FLEX's sign-in page itself if you land there (content/autologin.js).
// Unticking Remember me or pressing Logout on FLEX forgets the password and stops the sign-ins.
const KEEPALIVE_MINUTES = 5;

async function rememberState() {
  const st = await chrome.storage.local.get(["mwKeepSignedIn", "mwRememberRoll", "mwRememberPass"]);
  // Only an explicit tick at the last sign-in counts (set by content/login.js), never an old
  // remembered roll number on its own, so Remember me off really means off.
  const on = st.mwKeepSignedIn === true;
  const creds = on && st.mwRememberRoll && st.mwRememberPass ? { roll: st.mwRememberRoll, pass: st.mwRememberPass } : null;
  return { on, creds };
}
const rememberedSignIn = async () => (await rememberState()).creds;

// Never sign in out of sight while you are using FLEX yourself: if FLEX allows one session per
// account, a second sign-in would end the one in your tab. So no background sign-in while a FLEX
// tab is open, or within SIGNIN_QUIET_MINUTES of you signing in on FLEX's page (content/login.js).
const SIGNIN_QUIET_MINUTES = 15;
async function userOnFlex() {
  try {
    const tabs = await chrome.tabs.query({ url: "https://flexstudent.nu.edu.pk/*" });
    if (tabs.length) return true;
  } catch (_) {}
  const { mwSignedInAt } = await chrome.storage.local.get("mwSignedInAt");
  return !!mwSignedInAt && Date.now() - mwSignedInAt < SIGNIN_QUIET_MINUTES * 60e3;
}

async function keepAlive() {
  const [{ on, creds }, { mwAlive }] = await Promise.all([
    rememberState(), chrome.storage.local.get("mwAlive"),
  ]);
  if (busy || !(await isEnabled())) return;
  if (!on && !mwAlive) return; // not signed in on FLEX since the session last ended: nothing to keep
  busy = true;
  try {
    const alive = await signedIn();
    if (alive) { // that page load was the keep-alive
      await chrome.storage.local.set({ mwAlive: true, mwAliveAt: Date.now() });
      return;
    }
    if (alive === null) return; // no clear answer: try again next time
    if (mwAlive) await chrome.storage.local.set({ mwAlive: false }); // stop asking until the next sign-in
    if (!on || !creds) return; // no Remember me password: nothing to sign in again with
    if (await userOnFlex()) return; // FLEX's own page will sign you in (content/autologin.js)
    const { rememberBlocked } = await chrome.storage.local.get("rememberBlocked");
    if (rememberBlocked) return; // that password failed before: wait for the next sign-in on FLEX
    const login = await autoLogin(creds.roll, creds.pass, false);
    if (login === "ok") await chrome.storage.local.set({ rememberBlocked: false });
    else if (login !== "check-not-passed") await chrome.storage.local.set({ rememberBlocked: true });
  } catch (_) {
  } finally {
    busy = false;
  }
}

// FLEX's sign-in page opened in a tab (not by us): content/autologin.js asks for the remembered
// sign-in. One try per tab every 2 minutes, so a changed password can't cause a sign-in loop;
// once that tab reaches a signed-in FLEX page (content/login.js says so), it may try again.
const pageTries = new Map(); // tabId -> time of last try
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === "flex-signed-in") {
    if (fromCheck(sender)) return; // the sign-in check's own isolated session, not yours
    if (sender.tab) pageTries.delete(sender.tab.id);
    chrome.storage.local.set({ mwAlive: true, mwAliveAt: Date.now() }); // a signed-in FLEX page: keep this session going
    if (typeof msg.home === "string" && msg.home.startsWith("https://flexstudent.nu.edu.pk/")) {
      chrome.storage.local.set({ mwHomeUrl: msg.home });
    }
    return;
  }
  const ours = senderOrigin(sender) === "https://flexstudent.nu.edu.pk" && sender.tab && sender.frameId === 0;
  // content/signin-fast.js: FLEX's sign-in address was opened. Still signed in? Then go home.
  if (msg && msg.type === "remember-check") {
    if (pending || !ours) return reply(null);
    (async () => {
      const [{ on, creds }, url, { rememberBlocked }] = await Promise.all([
        rememberState(), homeUrl(), chrome.storage.local.get("rememberBlocked"),
      ]);
      if (!on) return reply({ on: false });
      // Not clearly signed out (an error page or a network blip) counts as signed in: going home
      // costs nothing, and if FLEX does send the tab back here, signin-fast.js won't go home twice.
      const alive = (await signedIn()) !== false;
      // Will content/autologin.js sign in on this page? Same rules as "remember-signin" below.
      const tried = Date.now() - (pageTries.get(sender.tab.id) || 0) < 120e3;
      reply({ on: true, signedIn: alive, willSignIn: !!creds && !rememberBlocked && !tried, url });
    })().catch(() => reply(null));
    return true;
  }
  if (!msg || msg.type !== "remember-signin") return;
  if (pending || !ours) return reply(null);
  const last = pageTries.get(sender.tab.id) || 0;
  if (Date.now() - last < 120e3) return reply(null);
  Promise.all([rememberedSignIn(), chrome.storage.local.get("rememberBlocked")]).then(async ([creds, { rememberBlocked }]) => {
    if (!creds || rememberBlocked) return reply(null);
    // Still signed in after all (signin-fast.js is taking you home): don't sign in a second time.
    // signin-fast.js asked the same thing a moment ago as the page opened, so reuse that answer
    // instead of asking FLEX again.
    if ((await signedInRecently()) === true) return reply(null);
    pageTries.set(sender.tab.id, Date.now());
    reply(creds);
  }).catch(() => reply(null));
  return true;
});

// FLEX's home page: the sidebar's Home link as last seen (it carries a ?dump= token), else /Home.
async function homeUrl() {
  const { mwHomeUrl } = await chrome.storage.local.get("mwHomeUrl");
  return mwHomeUrl || "https://flexstudent.nu.edu.pk/Home";
}

chrome.tabs.onRemoved.addListener((id) => pageTries.delete(id));

// Loading FLEX's sign-in page ends the session on FLEX's side, and the bare site address (a fresh
// link, a bookmark, typing flexstudent.nu.edu.pk) is sent there too. So by the time signin-fast.js
// could ask, you really are signed out. While the session is known to be alive (mwAlive), those
// addresses open ui/go.html instead, before FLEX sees them: it asks here whether you are still
// signed in and goes to the home page if so, else to /Login?ffx=1, the normal sign-in page (the
// query keeps this rule off it, so it can never loop).
const HOME_RULE_ID = 4102;
async function syncHomeRule() {
  try {
    const [{ mwAlive }, on] = await Promise.all([chrome.storage.local.get("mwAlive"), isEnabled()]);
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [HOME_RULE_ID],
      addRules: on && mwAlive ? [{
        id: HOME_RULE_ID,
        priority: 1,
        action: { type: "redirect", redirect: { extensionPath: "/ui/go.html" } },
        condition: {
          regexFilter: "^https?://flexstudent\\.nu\\.edu\\.pk/?(login/?)?$",
          isUrlFilterCaseSensitive: false,
          resourceTypes: ["main_frame"],
        },
      }] : [],
    });
  } catch (_) {}
}
syncHomeRule();
// From ui/go.html: where should FLEX open?
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.type !== "go-where") return;
  (async () => {
    const alive = await signedIn();
    await chrome.storage.local.set(alive === false ? { mwAlive: false } : alive ? { mwAliveAt: Date.now() } : {});
    reply(alive === false ? LOGIN_URL + "?ffx=1" : await homeUrl());
  })().catch(() => reply(LOGIN_URL + "?ffx=1"));
  return true;
});

// ---- Update notice ----
// Unpacked installs never update themselves, so once a day look at the latest GitHub release
// and remember it. When it is newer than this copy, the toolbar icon gets a "NEW" badge and the
// popup links to the Chrome Web Store, where FixForFlex is now published. The request is a plain anonymous GET to GitHub's public API:
// nothing about the user or this copy is sent.
const RELEASES_API = "https://api.github.com/repos/Hassaan459/FixForFlex/releases/latest";
// GitHub releases no longer carry a zip: new versions ship through the stores.
const CHROME_STORE_URL = "https://chromewebstore.google.com/detail/fixforflex/lpoiadgibcikiljlhhaampdcbdnjicga";
// The alarm wakes once a day; the gap is a bit under a day so a slightly early alarm doesn't skip a day.
const UPDATE_MIN_GAP_HOURS = 20;

function newer(a, b) { // true if version a > version b ("1.10" > "1.9", "1.1" > "1.0")
  const pa = String(a).replace(/^v/i, "").split(".").map(Number);
  const pb = String(b).replace(/^v/i, "").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

// The badge on the toolbar icon. Chrome forgets it on restart, so it is set again from storage.
// Keep the survey dot visible until the popup saves a vote receipt. Then restore the usual
// priority: "NEW" for a newer version, or a dot for unread release notes.
let badgeSync = Promise.resolve();
function syncBadge() {
  badgeSync = badgeSync.then(async () => {
    const { androidSurveyReceipt, enabled, update, whatsNew } = await chrome.storage.local.get([
      "androidSurveyReceipt", "enabled", "update", "whatsNew",
    ]);
    const current = chrome.runtime.getManifest().version;
    const on = enabled !== false;
    const showSurvey = !androidSurveyReceipt;
    const showUpdate = !!update && newer(update.version, current) && on;
    const showNotes = on && !!whatsNew && whatsNew.version === current && !whatsNew.seen;
    const text = showSurvey ? "•" : showUpdate ? "NEW" : showNotes ? "•" : "";
    if (text) {
      await chrome.action.setBadgeBackgroundColor({ color: showSurvey ? "#7951B7" : "#00ADEF" });
      if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: "#ffffff" });
    }
    await chrome.action.setBadgeText({ text });
    await chrome.action.setTitle({
      title: showSurvey ? "FixForFlex: vote on an Android app"
        : showUpdate ? `FixForFlex: version ${update.version} is out`
        : showNotes ? `FixForFlex: what's new in ${current}` : "FixForFlex",
    });
  }).catch(() => {});
  return badgeSync;
}

// What's new: after an update to a version that has notes in ui/whatsnew.json, the popup shows
// them once and the icon gets a dot until the popup is opened. Never on a fresh install, and not
// when the version didn't change (reloading an unpacked copy also reports "update").
async function noteWhatsNew(previousVersion) {
  try {
    const current = chrome.runtime.getManifest().version;
    if (!previousVersion || !newer(current, previousVersion)) return;
    const res = await fetch(chrome.runtime.getURL("ui/whatsnew.json"));
    const notes = await res.json();
    if (notes.version === current && Array.isArray(notes.notes) && notes.notes.length) {
      await chrome.storage.local.set({ whatsNew: { version: current, seen: false } });
    } else {
      await chrome.storage.local.remove("whatsNew"); // no notes this time: don't keep an old version's
    }
  } catch (_) {}
}

// Looks at GitHub at most once every UPDATE_MIN_GAP_HOURS (force: right after install or update).
async function checkForUpdate(force = false) {
  try {
    if (!SELF_UPDATING) { await chrome.storage.local.remove("update"); return; } // the store updates it
    if (!(await isEnabled())) return;
    const { updateCheckedAt } = await chrome.storage.local.get("updateCheckedAt");
    if (!force && updateCheckedAt && Date.now() - updateCheckedAt < UPDATE_MIN_GAP_HOURS * 36e5) return;
    const res = await fetch(RELEASES_API, {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
      credentials: "omit",
    });
    if (!res.ok) return; // offline, rate-limited, or the repo is private: say nothing, try again tomorrow
    const rel = await res.json();
    const version = String(rel.tag_name || "").replace(/^v/i, "");
    const current = chrome.runtime.getManifest().version;
    await chrome.storage.local.set({
      updateCheckedAt: Date.now(),
      update: newer(version, current) ? { version, url: CHROME_STORE_URL, page: rel.html_url } : null,
    });
  } catch (_) {}
}

// ---- Alarms ----
const UPDATE_ALARM_MINUTES = 24 * 60;
async function setupAlarms() {
  const cfg = await settings();
  await chrome.alarms.clear("check-marks");
  if (!(await isEnabled())) {
    await chrome.alarms.clear("keep-alive");
    await chrome.alarms.clear("check-update");
    return;
  }
  const every = (await isOwner(cfg.flexRoll)) ? Math.max(1, Number(cfg.watchEvery) || STANDARD_EVERY) : STANDARD_EVERY;
  if (cfg.watchEnabled) chrome.alarms.create("check-marks", { periodInMinutes: every });
  if (!(await chrome.alarms.get("keep-alive"))) chrome.alarms.create("keep-alive", { delayInMinutes: 1, periodInMinutes: KEEPALIVE_MINUTES });
  // Wakes once a day; checkForUpdate goes to GitHub at most once a day. Older copies
  // made this alarm with a different period, so it is made again if it doesn't match.
  const up = await chrome.alarms.get("check-update");
  if (!SELF_UPDATING) { if (up) await chrome.alarms.clear("check-update"); }
  else if (!up || up.periodInMinutes !== UPDATE_ALARM_MINUTES) {
    chrome.alarms.create("check-update", { delayInMinutes: 1, periodInMinutes: UPDATE_ALARM_MINUTES });
  }
}

chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  syncBadge();
  if (reason === "update") {
    await noteWhatsNew(previousVersion);
    // Copies from before the Settings page kept the sign-in in config.js and always watched.
    // Keep watching (every minute, as before).
    const st = await chrome.storage.local.get(["rows", "watchEnabled", "flexRoll"]);
    if (st.rows && st.watchEnabled === undefined) {
      await chrome.storage.local.set({ watchEnabled: true, watchEvery: 1 });
    }
  }
  chrome.storage.local.remove("stayAlive"); // the old "Stay signed in" switch; keep-alive always runs now
  chrome.storage.local.remove("olderSemesters"); // saved list from the removed older-semesters feature
  await syncContentScripts();
  await setupAlarms();
  if ((await signedIn()) === true) await chrome.storage.local.set({ mwAlive: true, mwAliveAt: Date.now() });
  await checkForUpdate(true); // also clears the notice once this copy is the newest
});
chrome.runtime.onStartup.addListener(() => { setupAlarms(); syncBadge(); setTimeout(keepAlive, 15e3); });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "check-marks") check();
  if (a.name === "check-update") checkForUpdate();
  if (a.name === "keep-alive") keepAlive();
});
// Popup changed the schedule: start over with the new one.
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local") return;
  if (ch.enabled || ch.update || ch.whatsNew || ch.androidSurveyReceipt) syncBadge();
  if (ch.enabled) {
    (async () => {
      await syncContentScripts();
      await setupAlarms();
      await syncHomeRule();
      if (!(await isEnabled())) { pending = null; await closeOffscreen(); }
      else checkForUpdate();
      await reloadFlexTabs();
    })();
    return;
  }
  if (ch.mwAlive || ch.mwHomeUrl) syncHomeRule();
  if (ch.watchEnabled || ch.watchEvery || ch.flexRoll) {
    setupAlarms();
    if (ch.watchEnabled && ch.watchEnabled.newValue === true && !ch.watchEnabled.oldValue) check(true);
  }
  if (ch.flexRoll || ch.flexPass) chrome.storage.local.set({ loginBlocked: false });
  // A new password from the FLEX sign-in page: try it again even if the old one failed.
  if (ch.mwRememberPass && ch.mwRememberPass.newValue) chrome.storage.local.set({ rememberBlocked: false });
});
// From the popup.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg && msg.type === "check-now") { check(true).then(() => reply({ done: true })); return true; }
});
// ---- GPA Planner: the Transcript, read through a real page visit ----
// FLEX answers background requests for /Student/Transcript with a redirect to /Login (following it ends your
// session) and serves the page only to real visits. So whenever a FLEX page loads and there's no saved
// Transcript (or the Marks page finds it lacks this semester), the Transcript is opened in a background tab
// next to it; transcript.js saves it there and the tab closes. With a saved copy nothing happens.
// A tab that lands on the sign-in page closes at once; at most one try every 2 minutes.
const TRANSCRIPT_URL = "https://flexstudent.nu.edu.pk/Student/Transcript";
const TRANSCRIPT_GAP_MS = 2 * 60e3, TRANSCRIPT_WAIT_MS = 90e3;
const transcriptTabId = async () => ((await chrome.storage.session.get("ffxTranscriptTab")).ffxTranscriptTab ?? null);
const closeTranscriptTab = async (id) => {
  if (id !== (await transcriptTabId())) return;
  await chrome.storage.session.remove("ffxTranscriptTab");
  chrome.tabs.remove(id).catch(() => {});
};
async function openTranscriptTab(from) {
  const open = await transcriptTabId();
  if (open !== null && (await chrome.tabs.get(open).catch(() => null))) return { ok: false, why: "already open" };
  const { ffxTranscriptTabAt = 0 } = await chrome.storage.local.get("ffxTranscriptTabAt");
  if (Date.now() - ffxTranscriptTabAt < TRANSCRIPT_GAP_MS) return { ok: false, why: "tried less than 2 minutes ago" };
  await chrome.storage.local.set({ ffxTranscriptTabAt: Date.now() });
  const t = await chrome.tabs.create({ url: TRANSCRIPT_URL, active: false, ...(from ? { windowId: from.windowId, index: from.index + 1 } : {}) });
  await chrome.storage.session.set({ ffxTranscriptTab: t.id });
  setTimeout(() => closeTranscriptTab(t.id), TRANSCRIPT_WAIT_MS);
  return { ok: true };
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === "ffx-transcript-saved" && sender.tab) { setTimeout(() => closeTranscriptTab(sender.tab.id), 300); return; }
  if (!msg || msg.type !== "ffx-open-transcript") return;
  openTranscriptTab(sender.tab).then(reply, (e) => reply({ ok: false, why: String(e && e.message || e) }));
  return true;
});
chrome.tabs.onUpdated.addListener(async (id, info, tab) => {
  if (info.url && /\/Login/i.test(info.url)) { closeTranscriptTab(id); return; }
  // Any FLEX page (signed in) finished loading: save the Transcript if there's no copy yet.
  if (info.status !== "complete" || !tab || !/^https:\/\/flexstudent\.nu\.edu\.pk\/(?!Login)/i.test(tab.url || "")) return;
  if (checkTabs.has(id)) return; // the sign-in check's container tab
  if (/\/Student\/Transcript/i.test(tab.url) || id === (await transcriptTabId())) return;
  const { ffxTranscript } = await chrome.storage.local.get("ffxTranscript");
  if (ffxTranscript && ffxTranscript.sems && ffxTranscript.sems.length) return;
  openTranscriptTab(tab).catch(() => {});
});
