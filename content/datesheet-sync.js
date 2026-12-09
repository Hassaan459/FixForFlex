// FixForFlex: exam datesheet. Loaded by background.js (importScripts), not a page script.
//
// FAST posts each datesheet as a Google Sheet that only FAST Google accounts can open, and
// announces it by email. This finds it and keeps the student's own exams for FLEX's home page
// (content/exams.js):
//  1. Finds the FAST account (…nu.edu.pk) among the Google accounts signed in to this browser.
//     A personal account signed in to Chrome doesn't matter: every signed-in account is tried.
//  2. Reads that inbox's Gmail feed (unread mail only) for a "date sheet" email and takes the
//     Sheets link from it. content/datesheet-capture.js also picks the link up when the email,
//     or the sheet itself, is opened, so a read email still counts.
//  3. Opens the sheet as that account and keeps only rows with the student's FLEX courses.
// Everything stays in this browser: nothing is sent anywhere but Google and FLEX themselves.
const DS_RE = /date\s*-?\s*sheet/i;
const DS_FAST_MAIL = /@([a-z0-9-]+\.)*nu\.edu\.pk$/i;
const DS_CHECK_MINUTES = 60;   // how often to look at Gmail
const DS_SHEET_HOURS = 6;      // how often to read the sheet again (datesheets get revised)

const dsDecode = (s) => String(s || "")
  .replace(/<[^>]*>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#39;|&#x27;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&")
  .replace(/\s+/g, " ").trim();

// ---- 1. The FAST Google account ----
// /mail/u/N/ is the Nth signed-in account. Past the last one Google answers with an earlier
// account (or a sign-in page), so the search stops at the first repeat.
async function dsFastAccount() {
  const seen = new Set();
  for (let u = 0; u < 8; u++) {
    let res;
    try { res = await fetch(`https://mail.google.com/mail/u/${u}/feed/atom`, { credentials: "include", cache: "no-store" }); }
    catch (_) { return { error: true }; }
    if (!res.ok) break;
    const xml = await res.text();
    const email = ((xml.match(/<title>[^<]*?([\w.+-]+@[\w.-]+)\s*<\/title>/) || [])[1] || "").toLowerCase();
    if (!email || seen.has(email)) break;
    seen.add(email);
    if (DS_FAST_MAIL.test(email)) return { u, email, xml };
  }
  return null;
}

// ---- 2. The datesheet email ----
function dsSheetLink(text) {
  const t = String(text || "").replace(/&amp;/g, "&").replace(/%2F/gi, "/").replace(/%3A/gi, ":").replace(/%23/g, "#").replace(/%3D/gi, "=");
  const m = t.match(/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})([^\s"'<>]*)/);
  if (!m) return null;
  const gid = (m[2].match(/[#?&]gid=(\d+)/) || [])[1] || null;
  return { id: m[1], gid };
}

function dsFeedEntries(xml) {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    title: dsDecode((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1]),
    summary: dsDecode((e.match(/<summary>([\s\S]*?)<\/summary>/) || [])[1]),
    id: (e.match(/<id>[^<]*?(\d{6,})<\/id>/) || [])[1] || "",
    at: Date.parse((e.match(/<issued>([^<]+)<\/issued>/) || [])[1]) || Date.now(),
  }));
}

// The feed only has the first lines of an email, so the link usually needs the email itself:
// Gmail's print view of that one message is plain HTML.
async function dsMessageLink(u, msgId) {
  const urls = [`https://mail.google.com/mail/u/${u}/?view=pt&search=all&permmsgid=msg-f:${msgId}`];
  try {
    const page = await (await fetch(`https://mail.google.com/mail/u/${u}/`, { credentials: "include" })).text();
    const ik = (page.match(/[?&"]ik["=:]+"?([0-9a-f]{10})\b/) || page.match(/GM_ID_KEY\s*=\s*"([0-9a-f]+)"/) || [])[1];
    if (ik) urls.unshift(`https://mail.google.com/mail/u/${u}/?ik=${ik}&view=pt&search=all&permmsgid=msg-f:${msgId}`);
  } catch (_) {}
  for (const url of urls) {
    try {
      const res = await fetch(url, { credentials: "include", cache: "no-store" });
      if (!res.ok) continue;
      const link = dsSheetLink(await res.text());
      if (link) return link;
    } catch (_) {}
  }
  return null;
}

// ---- 3. Reading the sheet ----
// "Download as HTML" (a .zip with one page per tab, merged cells kept as rowspan/colspan) gives
// every tab. If the sheet doesn't allow downloads, a CSV of the linked tab is the fallback.
// Reads a .zip (as Google's "Download as HTML" export makes it) using its central directory,
// since the export doesn't put sizes in the local headers. Returns [{ name, text }].
async function dsUnzip(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  let e = b.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) return [];
  const count = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const files = [];
  for (let i = 0; i < count && dv.getUint32(p, true) === 0x02014b50; i++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!/\.html?$/i.test(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = b.slice(start, start + size);
    const text = method === 8
      ? await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text()
      : new TextDecoder().decode(data);
    files.push({ name, text });
  }
  return files;
}

function dsTableGrid(tableHtml) {
  const grid = [];
  const body = tableHtml.replace(/<thead[\s\S]*?<\/thead>/gi, "");
  (body.match(/<tr[\s\S]*?<\/tr>/gi) || []).forEach((tr, r) => {
    grid[r] = grid[r] || [];
    let c = 0;
    for (const m of tr.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)) {
      if (/freezebar/i.test(m[1])) continue;
      while (grid[r][c] !== undefined) c++;
      const rs = +((m[1].match(/rowspan="?(\d+)/i) || [])[1] || 1);
      const cs = +((m[1].match(/colspan="?(\d+)/i) || [])[1] || 1);
      const text = dsDecode(m[2].replace(/<br\s*\/?>/gi, " "));
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) (grid[r + i] = grid[r + i] || [])[c + j] = text;
      c += cs;
    }
  });
  return grid.map((row) => Array.from(row, (v) => v || ""));
}

function dsCsvGrid(csv) {
  const rows = [[]];
  let cell = "", q = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (q) {
      if (ch === '"' && csv[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { rows[rows.length - 1].push(cell.trim()); cell = ""; }
    else if (ch === "\n") { rows[rows.length - 1].push(cell.trim()); cell = ""; rows.push([]); }
    else if (ch !== "\r") cell += ch;
  }
  rows[rows.length - 1].push(cell.trim());
  return rows;
}

async function dsFetchSheet(id, u, gid) {
  const base = `https://docs.google.com/spreadsheets/d/${id}`;
  const auth = u != null ? `&authuser=${u}` : "";
  const get = async (url) => {
    const res = await fetch(url, { credentials: "include", cache: "no-store" });
    return res.ok && !/accounts\.google\.com|ServiceLogin/i.test(res.url) ? res : null;
  };
  try {
    const res = await get(`${base}/export?format=zip${auth}`);
    if (res && /zip/i.test(res.headers.get("content-type") || "")) {
      const disp = res.headers.get("content-disposition") || "";
      let title = "";
      try { title = decodeURIComponent((disp.match(/filename\*=UTF-8''([^;]+)/i) || [])[1] || "").replace(/\.zip$/i, ""); } catch (_) {}
      const files = await dsUnzip(await res.arrayBuffer());
      const grids = files.flatMap((f) => [...f.text.matchAll(/<table[^>]*waffle[\s\S]*?<\/table>/gi)].map((m) => dsTableGrid(m[0])));
      if (grids.length) return { ok: true, grids, title };
    }
  } catch (_) {}
  for (const url of [`${base}/gviz/tq?tqx=out:csv&gid=${gid || 0}${auth}`, `${base}/export?format=csv&gid=${gid || 0}${auth}`]) {
    try {
      const res = await get(url);
      if (res && /csv/i.test(res.headers.get("content-type") || "")) return { ok: true, grids: [dsCsvGrid(await res.text())], title: "" };
    } catch (_) {}
  }
  return { ok: false };
}

// ---- Finding the student's exams in the sheet ----
const DS_MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DS_MON_RE = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";

// Returns "YYYY-MM-DD" or null. Numeric dates are day first, as FAST writes them.
// With no year, the one that puts the date closest to today is used.
function dsParseDate(s, now = new Date()) {
  s = String(s || "");
  let d, mo, y, m;
  if ((m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/))) [, y, mo, d] = m;
  else if ((m = s.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.,]*${DS_MON_RE}(?:[\\s\\-/.,]*(\\d{4}|\\d{2})\\b)?`, "i")))) { d = m[1]; mo = DS_MON[m[2].toLowerCase()]; y = m[3]; }
  else if ((m = s.match(new RegExp(`\\b${DS_MON_RE}\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(\\d{4}))?`, "i")))) { mo = DS_MON[m[1].toLowerCase()]; d = m[2]; y = m[3]; }
  else if ((m = s.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})\b/))) [, d, mo, y] = m;
  else return null;
  d = +d; mo = +mo;
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return null;
  if (y) { y = +y; if (y < 100) y += 2000; }
  else {
    const t = now.getFullYear();
    y = [t - 1, t, t + 1].sort((a, b) => Math.abs(new Date(a, mo - 1, d) - now) - Math.abs(new Date(b, mo - 1, d) - now))[0];
  }
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// "9:00 AM - 12:00 PM", "09:00-12:00", "2 pm": returns { text, mins } (mins = start, for sorting).
function dsParseTime(s) {
  const m = String(s || "").replace(/\b\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}\b/g, " ").match(/\b(\d{1,2})(?::|\.)(\d{2})\s*([ap]\.?m\.?)?(?:\s*(?:-|–|to)\s*(\d{1,2})(?::|\.)(\d{2})\s*([ap]\.?m\.?)?)?|\b(\d{1,2})\s*([ap]\.?m\.?)(?=\W|$)/i);
  if (!m) return null;
  let h = +(m[1] || m[7]);
  const ap = (m[3] || m[6] || m[8] || "").toLowerCase();
  if (h > 23) return null;
  if (/p/.test(ap) && h < 12) h += 12;
  if (/a/.test(ap) && h === 12) h = 0;
  return { text: m[0].replace(/\s+/g, " ").trim(), mins: h * 60 + +(m[2] || 0) };
}

// "CS2001" also matches "CS-2001" and "CS 2001", but not "CS20011".
function dsCodeRe(code) {
  const m = String(code).toUpperCase().match(/^([A-Z]+)\s*-?\s*(\d+)([A-Z]?)$/);
  if (!m) return null;
  return new RegExp(`(^|[^A-Z0-9])${m[1]}\\s*-?\\s*${m[2]}${m[3]}(?![0-9])`, "i");
}

// For each cell with one of the courses: the date is in the same row, or above it in the
// same column (a heading or a merged cell), or in a row above; the same goes for the time.
function dsFindExams(grids, courses) {
  const res = courses.map((c) => ({ ...c, re: dsCodeRe(c.code) })).filter((c) => c.re);
  const out = new Map();
  const up = (g, r, c, fn) => { for (let i = r - 1; i >= 0; i--) { const v = fn((g[i] || [])[c]); if (v) return v; } return null; };
  const inRow = (row, fn, skip) => { for (let j = 0; j < row.length; j++) { if (j === skip) continue; const v = fn(row[j]); if (v) return v; } return null; };
  for (const g of grids) {
    g.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell) return;
      for (const course of res) {
        if (!course.re.test(cell)) continue;
        let date = dsParseDate(cell) || inRow(row, dsParseDate, c) || up(g, r, c, dsParseDate);
        if (!date) for (let i = r - 1; i >= 0 && !date; i--) date = inRow(g[i] || [], dsParseDate);
        if (!date) continue;
        const time = dsParseTime(cell) || inRow(row, dsParseTime, c) || up(g, r, c, dsParseTime);
        const key = `${course.code}|${date}`;
        if (!out.has(key)) out.set(key, { code: course.code, title: course.title, date, time: time ? time.text : "", mins: time ? time.mins : null });
      }
    }));
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.mins ?? 0) - (b.mins ?? 0));
}

// ---- The student's courses, from FLEX's marks page ----
async function dsCourses() {
  const { dsCourseList, dsCoursesAt } = await chrome.storage.local.get(["dsCourseList", "dsCoursesAt"]);
  if (dsCourseList && dsCourseList.length && Date.now() - dsCoursesAt < 6 * 3600e3) return dsCourseList;
  try {
    const semId = await currentSemId();
    const res = await fetch(semId ? `${MARKS_PAGE}?semid=${semId}` : MARKS_PAGE, { credentials: "include", cache: "no-store" });
    if (res.ok && !/login/i.test(res.url)) {
      const list = splitByCourse(await res.text()).map((c) => ({
        code: c.code,
        title: c.title.replace(new RegExp("^\\s*" + c.code + "\\s*[-:]?\\s*"), "").replace(/\s*\([^)]*\)\s*$/, "").trim(),
      }));
      if (list.length) {
        await chrome.storage.local.set({ dsCourseList: list, dsCoursesAt: Date.now() });
        return list;
      }
    }
  } catch (_) {}
  return dsCourseList || [];
}

// ---- Putting it together ----
const dsToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dsUpcoming = (exams) => (exams || []).filter((e) => e.date >= dsToday());
let dsBusy = false;

// Reads a datesheet and keeps it if it has upcoming exams for this student (or nothing better is
// kept already). Returns true if it was kept.
async function dsReadSheet(link, title, acct, announce) {
  const sheet = await dsFetchSheet(link.id, acct ? acct.u : null, link.gid);
  if (!sheet.ok) return false;
  const courses = await dsCourses();
  if (!courses.length) return false;
  const exams = dsFindExams(sheet.grids, courses);
  const { dsExams: kept } = await chrome.storage.local.get("dsExams");
  const isNew = !kept || kept.id !== link.id;
  if (isNew && kept && dsUpcoming(kept.exams).length && !dsUpcoming(exams).length) return false;
  const url = `https://docs.google.com/spreadsheets/d/${link.id}/edit${acct ? `?authuser=${acct.u}` : ""}${link.gid ? `#gid=${link.gid}` : ""}`;
  await chrome.storage.local.set({ dsExams: { id: link.id, gid: link.gid, url, title: sheet.title || title || "Datesheet", exams, at: Date.now() } });
  const next = dsUpcoming(exams)[0];
  if (isNew && announce && next) {
    const day = new Date(next.date + "T00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    notify("Datesheet is out", `First exam: ${next.code} ${next.title}, ${day}${next.time ? `, ${next.time}` : ""}`);
  }
  return true;
}

async function dsRefresh(force = false) {
  if (dsBusy || !(await isEnabled())) return;
  dsBusy = true;
  try {
    const acct = await dsFastAccount();
    if (acct && acct.error) return; // offline: try again later
    await chrome.storage.local.set({ dsAccount: acct ? { u: acct.u, email: acct.email } : null, dsCheckedAt: Date.now() });

    if (acct) {
      const { dsSeen = [] } = await chrome.storage.local.get("dsSeen");
      const fresh = dsFeedEntries(acct.xml).filter((e) => e.id && !dsSeen.includes(e.id) && DS_RE.test(e.title + " " + e.summary));
      for (const e of fresh.sort((a, b) => b.at - a.at)) {
        const link = dsSheetLink(e.summary) || (await dsMessageLink(acct.u, e.id));
        dsSeen.push(e.id);
        if (link && (await dsReadSheet(link, e.title, acct, true))) break;
      }
      await chrome.storage.local.set({ dsSeen: dsSeen.slice(-50) });
    }

    // Read the kept sheet again now and then: datesheets get revised.
    const { dsExams } = await chrome.storage.local.get("dsExams");
    if (dsExams && (force || Date.now() - dsExams.at > DS_SHEET_HOURS * 3600e3)) {
      await dsReadSheet({ id: dsExams.id, gid: dsExams.gid }, dsExams.title, acct, false);
    }
  } catch (_) {
  } finally {
    dsBusy = false;
  }
}

// A link picked up in Gmail or from an open sheet (content/datesheet-capture.js).
async function dsFromPage(url, title) {
  const link = dsSheetLink(url);
  if (!link) return;
  const { dsExams, dsAccount } = await chrome.storage.local.get(["dsExams", "dsAccount"]);
  if (dsExams && dsExams.id === link.id && Date.now() - dsExams.at < 3600e3) return;
  await dsReadSheet(link, title, dsAccount, true);
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg) return;
  if (msg.type === "ds-link" && /^https:\/\/(mail|docs)\.google\.com$/.test(sender.origin || "")) {
    dsFromPage(String(msg.url || ""), String(msg.title || "").slice(0, 200));
  }
  if (msg.type === "ds-refresh" && sender.origin === "https://flexstudent.nu.edu.pk") {
    chrome.storage.local.get("dsCheckedAt").then(({ dsCheckedAt }) => {
      if (!dsCheckedAt || Date.now() - dsCheckedAt > 20 * 60e3) dsRefresh();
    });
  }
});

chrome.alarms.onAlarm.addListener((a) => { if (a.name === "check-datesheet") dsRefresh(); });
async function dsSetupAlarm() {
  if (!(await isEnabled())) return chrome.alarms.clear("check-datesheet");
  if (!(await chrome.alarms.get("check-datesheet"))) chrome.alarms.create("check-datesheet", { delayInMinutes: 2, periodInMinutes: DS_CHECK_MINUTES });
}
