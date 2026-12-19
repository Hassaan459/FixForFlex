// FixForFlex: signing in for you. Runs on the FLEX sign-in page in every frame. If background.js
// is in the middle of signing in again and this page is the one it opened (the hidden offscreen
// frame, or its fallback window), it fills in the roll number and password, waits for the
// Cloudflare check and clicks Sign In. Otherwise, on a normal tab, it does the same with the
// sign-in kept by Remember me, if there is one.
// It also does the popup's Save check (background.js validateSignIn), in a cookie-less frame
// inside an extension page: there it reports whether FLEX took the roll number and password.
(() => {
  // Inside one of FixForFlex's own hidden pages (Chrome only says so through ancestorOrigins).
  const inOurFrame = !!(location.ancestorOrigins && [...location.ancestorOrigins].some((o) => o.startsWith("chrome-extension://")));
  // Or the check's own tab (Firefox runs the check in a throwaway container tab, where there's no
  // extension frame around it): marked for this tab once background.js hands it the check's sign-in.
  let inCheckTab = false;
  try { inCheckTab = sessionStorage.getItem("ffxCheck") === "1"; } catch (_) {}
  if (!document.getElementById("frmlogin")) {
    // Not the sign-in page: in the check frame, that means Sign In went somewhere. Say where.
    if (inOurFrame || inCheckTab) {
      const cloudflare = /just a moment|attention required/i.test(document.title) || !!document.querySelector("#challenge-form, #challenge-running, #cf-wrapper");
      const signedIn = !!document.querySelector('a[href*="/Login/logout" i], a[href*="dump="]');
      try { chrome.runtime.sendMessage({ type: "autologin-landed", state: cloudflare ? "cloudflare" : signedIn ? "signed-in" : "other" }); } catch (_) {}
    }
    return;
  }
  try {
    chrome.runtime.sendMessage({ type: "autologin-ready" }, async (creds) => {
      if (chrome.runtime.lastError || !creds) return rememberMe();
      if (creds.checkDone) return reportRejected(); // the check's sign-in page came back
      if (!creds.roll) return rememberMe();
      if (creds.check) { try { sessionStorage.setItem("ffxCheck", "1"); } catch (_) {} }
      const result = await fillAndSubmit(creds.roll, creds.pass);
      try { chrome.runtime.sendMessage({ type: "autologin-result", result }); } catch (_) {}
    });
  } catch (_) {}

  // FLEX sent the sign-in page back after Sign In: pass on what it says (waiting a moment for
  // a message shown by its scripts), and whether that was about the Cloudflare check.
  // Visible error text on the page (hidden validation spans don't count).
  const shown = () => [...document.querySelectorAll(".alert, .m-alert, .toast-message, .toast, .text-danger, .field-validation-error, .validation-summary-errors, [role=alert], .swal2-content, .swal2-html-container, .swal2-title")]
    .filter((el) => el.getClientRects().length > 0)
    .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
  const classify = (text) => (/captcha|robot|cloudflare|turnstile|human verification/i.test(text) ? "check-not-passed" : "rejected");

  async function reportRejected() {
    let text = shown();
    for (let i = 0; i < 20 && !text; i++) { await new Promise((r) => setTimeout(r, 100)); text = shown(); }
    try { chrome.runtime.sendMessage({ type: "autologin-result", result: classify(text), message: text.slice(0, 200) }); } catch (_) {}
  }

  // FLEX may answer a wrong password without reloading the page (an in-page message), in which
  // case the sign-in page never comes back and nothing else would report it. Watch for new error text.
  async function watchForRejection(before) {
    for (let i = 0; i < 150 && document.getElementById("frmlogin"); i++) { // ~30 s
      await new Promise((r) => setTimeout(r, 200));
      const text = shown();
      if (text && text !== before) {
        try { chrome.runtime.sendMessage({ type: "autologin-result", result: classify(text), message: text.slice(0, 200) }); } catch (_) {}
        return;
      }
    }
  }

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
    const before = shown();
    btn.click();
    if (!keepRemember) watchForRejection(before);
    return "submitted";
  }
})();
