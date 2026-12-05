// See go.html. Replaces itself, so Back doesn't land here.
// If this tab was sent home a moment ago and FLEX sent it straight back, the home address isn't
// working: use the sign-in page instead of going round in circles.
const LOGIN = "https://flexstudent.nu.edu.pk/Login?ffx=1";
let last = 0;
try { last = +sessionStorage.getItem("ffxGo") || 0; } catch (_) {}
if (Date.now() - last < 10000) location.replace(LOGIN);
else chrome.runtime.sendMessage({ type: "go-where" }, (url) => {
  void chrome.runtime.lastError;
  const ok = typeof url === "string" && url.startsWith("https://flexstudent.nu.edu.pk/");
  try { sessionStorage.setItem("ffxGo", String(Date.now())); } catch (_) {}
  location.replace(ok ? url : LOGIN);
});
