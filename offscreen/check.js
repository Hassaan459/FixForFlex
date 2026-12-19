// See check.html. The frame must be credentialless before it loads anything: an ordinary frame
// would send your FLEX cookies, and just opening FLEX's sign-in page with them signs you out.
// So if this browser can't make one, nothing is loaded and background.js is told so.
const frame = document.createElement("iframe");
frame.width = 420;
frame.height = 600;
if ("credentialless" in frame) frame.credentialless = true;
if (frame.credentialless === true) {
  frame.src = "https://flexstudent.nu.edu.pk/Login";
  document.body.appendChild(frame);
} else {
  chrome.runtime.sendMessage({ type: "validate-frame", ok: false });
}
