// FixForFlex: opening FLEX's sign-in address (a bookmark, the bare site address) while Remember me
// is on. Runs at document_start in the top frame, before the sign-in form is drawn:
// - covers the page with "Signing you in…" so the form never flashes up;
// - asks background.js whether the FLEX session is still alive, and if it is, goes straight to
//   the home page;
// - otherwise leaves content/autologin.js to sign in with the Remember me sign-in underneath.
// If nothing has happened after a while (say the Cloudflare check wants a click), the cover is
// removed so you can see the form. Nothing happens when Remember me is off.
(() => {
  if (window.top !== window) return;
  // Drawn blank at once so the form doesn't flash up; "Signing you in…" appears only once
  // background.js says there is something to do. Any other answer (Remember me off, nothing
  // saved, no answer at all) removes the cover straight away and you get FLEX's normal form.
  let cover = document.createElement("div");
  cover.className = "mw-signing mw-signing--quiet";
  cover.setAttribute("role", "status");
  ffxSetHTML(cover, '<div class="mw-signing-box"><span class="mw-signing-spin"></span><span>Signing you in…</span></div>');
  (document.body || document.documentElement).appendChild(cover);
  const uncover = () => { if (cover) { cover.remove(); cover = null; } };
  let answered = false;
  setTimeout(() => { if (!answered) uncover(); }, 5000);

  try {
    chrome.runtime.sendMessage({ type: "remember-check" }, (res) => {
      answered = true;
      if (chrome.runtime.lastError || !res || !res.on) return uncover();
      // Go home, but only once per tab in a short while: if FLEX sends the tab straight back to
      // its sign-in page, the session really is gone, so sign in instead of going round in circles.
      let wentHome = 0;
      try { wentHome = +sessionStorage.getItem("mwWentHome") || 0; } catch (_) {}
      if (res.signedIn && res.url && Date.now() - wentHome > 20000) {
        try { sessionStorage.setItem("mwWentHome", String(Date.now())); } catch (_) {}
        location.replace(res.url);
        return;
      }
      if (!res.willSignIn) return uncover(); // nothing saved to sign in with (or it failed before)
      if (cover) cover.classList.remove("mw-signing--quiet");
      // If this page turns out to have no sign-in form, there's nothing to cover.
      const check = () => { if (!document.getElementById("frmlogin")) uncover(); };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", check, { once: true });
      else check();
      setTimeout(uncover, 25000); // e.g. the Cloudflare check wants a click
    });
  } catch (_) { uncover(); }
})();
