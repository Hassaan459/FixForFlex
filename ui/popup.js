// FixForFlex toolbar popup: on/off, notifications (with the FLEX sign-in they use), Check now, feedback quick fill, dark mode, update notice.
const $ = (id) => document.getElementById(id);
$("version").textContent = "v" + chrome.runtime.getManifest().version;

function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

function newer(a, b) { // same as background.js: true if version a > version b
  const pa = String(a).replace(/^v/i, "").split(".").map(Number);
  const pb = String(b).replace(/^v/i, "").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

function render(st) {
  $("watch").checked = !!st.watchEnabled;
  $("login").hidden = !st.watchEnabled;
  // Only a problem gets a line under "Notifications"; on and off speak for themselves.
  const last = st.watchEnabled && st.lastCheck;
  let text = "";
  if (last && last.status === "signed-out") text = "Signed out of FLEX. Save your sign-in below.";
  else if (last && last.status === "login-failed") text = "Couldn't sign in. Fix your roll number and password below.";
  else if (last && last.status === "check-failed") text = "FLEX's Cloudflare check blocked the background sign-in. Press Check now.";
  else if (last && last.status === "server-error") text = `FLEX isn't responding properly ${ago(last.at)}. This isn't your password; it will retry.`;
  else if (last && last.status === "error") text = `Couldn't reach FLEX ${ago(last.at)}.`;
  $("status").textContent = text;
  $("status").hidden = !text;

  // Hidden once this copy is that version or newer (the stored notice can be from before updating).
  const up = st.update && newer(st.update.version, chrome.runtime.getManifest().version) ? st.update : null;
  $("update").hidden = !up;
  if (up) { $("update").textContent = `New version available (${up.version}). Get it from the Chrome Web Store`; $("update").href = up.url; }
}

// ---- What's new after an update (background.js noteWhatsNew) ----
// Opening the popup clears the dot on the icon; the notes stay here until the cross is pressed.
chrome.storage.local.get("whatsNew", async ({ whatsNew }) => {
  const current = chrome.runtime.getManifest().version;
  if (!whatsNew || whatsNew.version !== current) return;
  let notes;
  try { notes = await (await fetch("whatsnew.json")).json(); } catch (_) { return; }
  if (notes.version !== current || !Array.isArray(notes.notes) || !notes.notes.length) return;
  $("whatsNewTitle").textContent = `New in ${current}`;
  $("whatsNewList").replaceChildren(...notes.notes.map((n) => Object.assign(document.createElement("li"), { textContent: n })));
  $("whatsNew").hidden = false;
  if (!whatsNew.seen) chrome.storage.local.set({ whatsNew: { ...whatsNew, seen: true } });
});
$("whatsNewClose").addEventListener("click", () => {
  $("whatsNew").hidden = true;
  chrome.storage.local.remove("whatsNew");
});

function setupAndroidSurvey() {
  const survey = $("androidSurvey");
  if (!survey.dataset.endpoint) return;

  const voteUrl = new URL("/vote", survey.dataset.endpoint);
  const receiptKey = "androidSurveyReceipt";
  const pendingKey = "androidSurveyPendingId";
  const storage = (globalThis.browser || chrome).storage.local;
  const firefoxConsent = chrome.runtime.getManifest().browser_specific_settings?.gecko?.data_collection_permissions?.optional;
  const options = [...survey.querySelectorAll("button[data-vote]")];
  const status = $("androidSurveyStatus");
  const setDisabled = (disabled) => options.forEach((option) => { option.disabled = disabled; });

  storage.get(receiptKey).then((result) => {
    survey.hidden = Boolean(result[receiptKey]);
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[receiptKey]) survey.hidden = Boolean(changes[receiptKey].newValue);
  });

  options.forEach((option) => {
    option.addEventListener("click", async () => {
      setDisabled(true);
      status.textContent = "Sending vote…";
      try {
        if (firefoxConsent?.includes("technicalAndInteraction")
          && !(await browser.permissions.request({ data_collection: ["technicalAndInteraction"] }))) {
          status.textContent = "Firefox needs your permission to send the vote.";
          return;
        }
        const saved = await storage.get([receiptKey, pendingKey]);
        if (saved[receiptKey]) { survey.hidden = true; return; }
        const id = saved[pendingKey] || crypto.randomUUID();
        if (!saved[pendingKey]) await storage.set({ [pendingKey]: id });

        const response = await fetch(voteUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          redirect: "error",
          body: JSON.stringify({ id, choice: option.dataset.vote }),
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw new Error("Vote rejected");
        const { choice } = await response.json();
        if (!options.some((answer) => answer.dataset.vote === choice)) throw new Error("Invalid vote receipt");
        await storage.set({ [receiptKey]: choice });
        survey.hidden = true;
      } catch (_) {
        status.textContent = "Couldn’t submit your vote. Try again.";
      } finally {
        setDisabled(false);
      }
    });
  });
}
setupAndroidSurvey();

// ---- FixForFlex on/off: off hides everything but the header ----
chrome.storage.local.get("enabled", (st) => showEnabled(st.enabled !== false));
chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch.enabled) showEnabled(ch.enabled.newValue !== false); });
function showEnabled(on) {
  $("enabled").checked = on;
  $("main").hidden = !on;
}
$("enabled").addEventListener("change", () => chrome.storage.local.set({ enabled: $("enabled").checked }));

const KEYS = ["watchEnabled", "lastCheck", "update", "flexRoll"];
chrome.storage.local.get(KEYS, render);
chrome.storage.onChanged.addListener(() => chrome.storage.local.get(KEYS, render));

$("watch").addEventListener("change", () => chrome.storage.local.set({ watchEnabled: $("watch").checked }));

$("check").addEventListener("click", () => {
  const b = $("check");
  b.disabled = true;
  b.textContent = "Checking…";
  chrome.runtime.sendMessage({ type: "check-now" }, () => {
    void chrome.runtime.lastError;
    // Say it finished (a change, if any, arrives as a notification), then go back to the button.
    b.textContent = "Checked";
    setTimeout(() => { b.disabled = false; b.textContent = "Check now"; }, 1400);
  });
});

// The switches have no visible label of their own; give screen readers and tooltips one.
[["enabled", "Turn FixForFlex on or off"], ["watch", "Notifications"], ["dark", "Dark mode for this popup"]].forEach(([id, label]) => {
  $(id).setAttribute("aria-label", label);
  if (!$(id).closest(".switch").title) $(id).closest(".switch").title = label;
});

// ---- FLEX sign-in, shown only while notifications are on ----
chrome.storage.local.get(["flexRoll", "flexPass", "watchEvery"], (st) => {
  showSaved(st.flexRoll && st.flexPass ? st.flexRoll : "");
  $("watchEvery").value = String(st.watchEvery || 30);
  if (!$("watchEvery").value) $("watchEvery").value = "30";
  syncOwner();
});

// Only the developer's own copy (by roll number, hashed) can change the interval; everyone else updates every 30 minutes.
const OWNER_HASH = "c2f8eeb78c0a0b1a25d9640795f5782d2986cc132eef84574d90688173739706";
async function isOwner(roll) {
  const norm = String(roll || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!norm) return false;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(norm));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("") === OWNER_HASH;
}
let savedRoll = "";
async function syncOwner() { $("everyRow").hidden = !(await isOwner(savedRoll || $("flexRoll").value)); }

// Once saved, the form folds into one line: "Signed in as 22I-0000  [Remove account]".
function showSaved(roll) {
  savedRoll = roll;
  $("loginForm").hidden = !!roll;
  $("loginSaved").hidden = !roll;
  $("savedRoll").textContent = roll;
  syncOwner();
}
$("flexRoll").addEventListener("input", syncOwner);

$("showPass").addEventListener("click", () => {
  const p = $("flexPass");
  p.type = p.type === "password" ? "text" : "password";
  $("showPass").textContent = p.type === "password" ? "Show" : "Hide";
});

let savedTimer;
// A short note under the form. Problems stay until the next try; "Fill in both." fades.
function said(text, stay = false) {
  $("saved").textContent = text;
  clearTimeout(savedTimer);
  if (!stay) savedTimer = setTimeout(() => ($("saved").textContent = ""), 2500);
}

// Save checks the roll number and password with FLEX first (background.js validateSignIn), in a
// hidden frame of its own, so it never signs you out of FLEX. Only a sign-in FLEX accepts is saved.
const SAY = {
  rejected: "Incorrect roll number or password.",
  "check-not-passed": "Couldn't check with FLEX: its Cloudflare check didn't pass. Nothing was saved.",
  timeout: "FLEX took too long to answer. Nothing was saved.",
  unclear: "Couldn't tell whether FLEX accepted it. Nothing was saved.",
  busy: "FixForFlex is signing in to FLEX right now. Try again in a minute.",
  unsupported: "This browser can't check a sign-in without signing you out of FLEX, so it wasn't checked.",
  error: "Couldn't check with FLEX. Nothing was saved.",
};
function saveLogin(force) {
  const roll = $("flexRoll").value.trim().toUpperCase();
  const pass = $("flexPass").value;
  if (!roll || !pass) return said("Fill in both.");
  $("flexRoll").value = roll;
  const b = $("saveLogin");
  b.disabled = true;
  $("saveAnyway").hidden = true;
  b.textContent = force ? "Saving…" : "Checking…";
  said(force ? "" : "Checking with FLEX…", true);
  const msg = { type: "validate-login", roll, pass, watchEvery: Number($("watchEvery").value) || 30, force };
  chrome.runtime.sendMessage(msg, (res) => {
    b.disabled = false;
    b.textContent = "Save";
    const r = (!chrome.runtime.lastError && res && res.result) || "error";
    if (r === "ok" || r === "saved-unchecked") { // saved by background.js
      said("");
      $("flexPass").value = "";
      return showSaved(roll);
    }
    said(SAY[r] || SAY.error, true);
    // Only when the check itself couldn't run: let them save it unchecked if they want.
    $("saveAnyway").hidden = !["check-not-passed", "timeout", "unclear", "unsupported", "error"].includes(r);
  });
}
$("saveLogin").addEventListener("click", () => saveLogin(false));
$("saveAnyway").addEventListener("click", () => saveLogin(true));
[$("flexRoll"), $("flexPass")].forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter" && !$("saveLogin").disabled) saveLogin(false); }));
$("watchEvery").addEventListener("change", () => chrome.storage.local.set({ watchEvery: Number($("watchEvery").value) || 30 }));
$("clearLogin").addEventListener("click", () => {
  $("flexRoll").value = "";
  $("flexPass").value = "";
  chrome.storage.local.remove(["flexRoll", "flexPass"], () => showSaved(""));
});

// ---- Dark mode for the popup only (FLEX keeps its own switch) ----
const isDark = () => document.documentElement.classList.contains("dark");
setTimeout(() => ($("dark").checked = isDark()), 0);
chrome.storage.local.get("uiMode", () => ($("dark").checked = isDark()));
$("dark").addEventListener("change", () => {
  const mode = $("dark").checked ? "dark" : "light";
  try { localStorage.setItem("uiMode", mode); } catch (_) {}
  chrome.storage.local.set({ uiMode: mode });
});

// ---- Feedback quick fill, only when the active tab is a feedback form ----
chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  if (!tab || !/^https:\/\/flexstudent\.nu\.edu\.pk\/Student\/FeedBackQuestions/i.test(tab.url || "")) return;
  chrome.tabs.sendMessage(tab.id, { type: "feedback-status" }, (res) => {
    if (chrome.runtime.lastError || !res || !res.questions) return;
    for (const o of res.options) $("answer").add(new Option(o, o));
    $("answer").value = res.options.includes("Agree") ? "Agree" : res.options[0] || "";
    $("feedback").hidden = false;
    $("fill").addEventListener("click", () => {
      chrome.tabs.sendMessage(tab.id, { type: "feedback-fill", answer: $("answer").value }, () => {
        void chrome.runtime.lastError;
        window.close();
      });
    });
  });
});
