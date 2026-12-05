// See go.html. Replaces itself, so Back doesn't land here.
// Fast path: FLEX was seen signed in within the last few minutes (a signed-in page, or the
// 5-minute keep-alive), so go home at once without asking FLEX. Otherwise background.js asks.
// If this tab was sent home a moment ago and FLEX sent it straight back, the session or the home
// address isn't working: use the sign-in page instead of going round in circles.
const LOGIN = "https://flexstudent.nu.edu.pk/Login?ffx=1";
const FRESH_MS = 10 * 60e3;
const go = (url) => {
  const ok = typeof url === "string" && url.startsWith("https://flexstudent.nu.edu.pk/");
  try { sessionStorage.setItem("ffxGo", String(Date.now())); } catch (_) {}
  location.replace(ok ? url : LOGIN);
};
let last = 0;
try { last = +sessionStorage.getItem("ffxGo") || 0; } catch (_) {}
if (Date.now() - last < 10000) location.replace(LOGIN);
else chrome.storage.local.get(["mwAlive", "mwAliveAt", "mwHomeUrl"], (st) => {
  if (st.mwAlive && Date.now() - (st.mwAliveAt || 0) < FRESH_MS) {
    return go(st.mwHomeUrl || "https://flexstudent.nu.edu.pk/Home");
  }
  chrome.runtime.sendMessage({ type: "go-where" }, (url) => { void chrome.runtime.lastError; go(url); });
});
