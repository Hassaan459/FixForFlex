// FixForFlex: signing in for you. Runs on the FLEX sign-in page in every frame. If background.js
// is in the middle of signing in again and this page is the one it opened (the hidden offscreen
// frame, or its fallback window), it fills in the roll number and password, waits for the
// Cloudflare check and clicks Sign In. Otherwise, on a normal tab, it does the same with the
// sign-in kept by Remember me, if there is one.
(() => {
  if (!document.getElementById("frmlogin")) return;
  try {
    chrome.runtime.sendMessage({ type: "autologin-ready" }, async (creds) => {
      if (chrome.runtime.lastError || !creds || !creds.roll) return rememberMe();
      const result = await fillAndSubmit(creds.roll, creds.pass);
      try { chrome.runtime.sendMessage({ type: "autologin-result", result }); } catch (_) {}
    });
  } catch (_) {}

  // Not a background sign-in: if you signed in last time with Remember me ticked (and haven't
  // pressed Logout since), sign in with that here, so FLEX's sign-in page just goes past.
  function rememberMe() {
    if (window.top !== window) return;
    try {
      chrome.runtime.sendMessage({ type: "remember-signin" }, (creds) => {
        if (chrome.runtime.lastError || !creds || !creds.roll) return;
        fillAndSubmit(creds.roll, creds.pass, true);
      });
    } catch (_) {}
  }

  async function fillAndSubmit(roll, pass, keepRemember = false) {
    const set = (el, value) => {
      el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const user = document.querySelector('input[name="username"]');
    const pw = document.querySelector('input[name="password"]');
    const btn = document.getElementById("m_login_signin_submit");
    if (!user || !pw || !btn) return "form-not-found";
    // Fill in straight away and wait for the Cloudflare check at the same time, instead of one
    // after the other: the check runs while the rest of the page is still loading.
    set(user, roll);
    set(pw, pass);
    const loaded = () => document.readyState === "complete";
    let justLoaded = false;
    if (!loaded()) window.addEventListener("load", () => { justLoaded = true; }, { once: true });

    // The check's answer lands in a hidden field; look every 100 ms so Sign In is pressed the
    // moment it's there. No field at all once the page has loaded means there is no check.
    const token = () => document.querySelector('[name="cf-turnstile-response"]');
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const t = token();
      if (t ? t.value : loaded()) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const t = token();
    if (t && !t.value) return "check-not-passed";
    // FLEX sets up its roll-number mask on page load, which can clear the field: if the page has
    // only just loaded, give its load handlers a moment, then fill the roll number again if needed.
    if (!loaded()) await new Promise((r) => window.addEventListener("load", r, { once: true }));
    if (justLoaded) await new Promise((r) => setTimeout(r, 50));
    if (pw.value !== pass) set(pw, pass);
    if (user.value !== roll) set(user, roll);
    // Signing in for Remember me: keep the box ticked, or login.js would take it as "forget me".
    const remember = document.getElementById("remember");
    if (keepRemember && remember && !remember.checked) remember.checked = true;
    btn.click();
    return "submitted";
  }
})();
