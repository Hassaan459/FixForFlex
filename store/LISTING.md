# Store listing text (copy and paste)

Everything for the Chrome Web Store and Firefox Add-ons (AMO) listings. Zips are built with `scripts/build-store.sh` (or `scripts\build-store.ps1` on Windows).

- Privacy policy URL: https://github.com/Hassaan459/FixForFlex/blob/main/PRIVACY.md
- Homepage / support URL: https://github.com/Hassaan459/FixForFlex
- Support / issues URL: https://github.com/Hassaan459/FixForFlex/issues
- Category: Chrome "Education" (or "Productivity > Tools"); Firefox "Other" plus "Productivity"
- Language: English
- Icon: `icons/icon128.png` (128x128)
- Screenshots (1280x800): `store/screenshots/` (5 files, rendered from the current extension; use all 5 on both stores)
- Small promo tile (Chrome, 440x280): `store/small-promo-440x280.png`

## Name

FixForFlex

## Short description / summary (Chrome max 132 characters, Firefox max 250)

Unofficial FAST FLEX portal enhancer: a cleaner look, correct course totals, attendance and GPA tools, and marks-change alerts.

## Full description

FixForFlex makes the FAST-NUCES FLEX student portal (flexstudent.nu.edu.pk) easier to read and use. It is an unofficial tool made by a student. It is not affiliated with or endorsed by FAST-NUCES.

What it adds:
• A clean, readable theme for every FLEX page, in light and dark mode, including Grade Report, PLO Report, fees and requests
• Correct course totals and grand totals on the Marks page, with class average, min and max
• An estimated grade and a what-if planner: type marks for upcoming exams and see your total change
• An All semesters view from the toolbar
• Absences left per course on the Attendance page
• What-if SGPA/CGPA, target CGPA and retakes on the Transcript page
• Credit hours and a fee estimate per semester on the Study Plan page
• One-click answers on course feedback forms (you still review and submit)
• Remember me: stay signed in, and get signed back in when FLEX ends your session
• Optional notifications when your marks change, even while FLEX is closed
• One-question Android app survey in the toolbar popup

Privacy: Your FLEX roll number and password stay in your browser and are only filled into FLEX's own sign-in page. If you vote in the Android app survey, FixForFlex sends your answer and a random vote ID to its survey service on Cloudflare. No analytics, ads or tracking.

You can switch the FLEX enhancements off from the toolbar popup.

## Chrome Web Store: Privacy practices tab

### Single purpose

FixForFlex improves one website, the FAST-NUCES FLEX student portal (flexstudent.nu.edu.pk): it restyles its pages, adds correct marks totals, attendance and GPA tools, keeps the user signed in, and can notify the user when their marks change.

### Permission justifications

- **alarms**: Runs the periodic jobs: the optional marks check every 30 minutes and the keep-alive that loads a FLEX page every 5 minutes so FLEX doesn't sign the user out.
- **notifications**: Shows a desktop notification when the user's marks change (only if they turn Notifications on) and when an automatic sign-in to FLEX needs their attention.
- **storage**: Saves the user's settings, the copy of their marks used to detect changes, and, only if they choose Remember me or save it for notifications, their FLEX roll number and password, all in local extension storage on the device.
- **scripting**: Registers FixForFlex's own bundled page scripts and styles for flexstudent.nu.edu.pk with chrome.scripting.registerContentScripts, so that the on/off switch in the popup can remove them completely and leave FLEX untouched. No remote code is injected.
- **offscreen**: When the FLEX session has expired, FLEX's sign-in page (which has a Cloudflare check) is loaded in a hidden offscreen document so the extension can sign the user back in without opening a window. Used only for that.
- **declarativeNetRequestWithHostAccess**: Two session rules, both limited to flexstudent.nu.edu.pk: (1) while the hidden sign-in runs, removes X-Frame-Options/CSP from FLEX's sign-in page only for frames that belong to no tab (the extension's own offscreen document) so it can load in a frame; (2) while the user is known to be signed in, sends the bare FLEX address and its sign-in address to the extension's own page, which forwards to FLEX's home page so the user isn't needlessly signed out.
- **Host permission (https://flexstudent.nu.edu.pk/\*)**: The extension only works on the FLEX portal. It needs this to restyle FLEX pages, read the marks/attendance/transcript pages to compute totals, check for new marks, keep the session alive and sign the user back in. It has no access to any other site.

### Remote code

No, I am not using remote code. (All JavaScript is in the package.)

### Data usage: what user data do you collect?

Tick:
- **Personally identifiable information** (FLEX roll number, name shown on FLEX pages)
- **Authentication information** (FLEX password, only if the user chooses Remember me or Notifications)
- **Website content** (marks and attendance read from FLEX pages)

- **User activity** (the Android app survey choice, only when submitted by the user)

FLEX data stays on the user's device or is sent to FLEX itself. The optional survey sends only the selected answer and a random vote ID to the survey service.

Then tick all three certifications:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

### Test instructions (Chrome "Test instructions" tab, optional)

FixForFlex only does something on flexstudent.nu.edu.pk, which needs a FAST-NUCES student account, so it can't be fully tested without one. With the extension installed, opening https://flexstudent.nu.edu.pk/Login shows the restyled sign-in page; the toolbar popup works without signing in.

## Firefox Add-ons (AMO)

- Upload `FixForFlex-firefox-<version>.zip`. When asked "Do you need to submit source code?", answer **No**: nothing is minified, transpiled or bundled. The Firefox zip is the same source as the repository, made by `scripts/build-store.sh` (manifest changes and chrome-extension:// to moz-extension:// in content/theme.css).
- Data collection: the manifest declares no required collection and optional `technicalAndInteraction` data. Firefox permission is requested when the user chooses a survey answer. Denying permission leaves the FLEX tools available.
- Compatible with Firefox 140 and newer, desktop only.
- Summary and description: same as above.
- Privacy policy: paste the text of PRIVACY.md (AMO wants the text itself, not a link).
- Notes to reviewer:

  FixForFlex only runs on flexstudent.nu.edu.pk, the FAST-NUCES student portal, which needs a student account. No code is minified. The toolbar survey sends the user's selected answer and a random vote ID to the survey service only after the user votes and grants Firefox permission. Users can opt in (Remember me on the FLEX sign-in page, or Notifications in the popup) to keep their FLEX roll number and password in storage.local so the extension can sign them back in when FLEX ends the session; they are only filled into FLEX's own sign-in page. The declarativeNetRequest redirect sends only the bare FLEX address and FLEX's /Login to the extension's own ui/go.html, which forwards back to FLEX. The "contextualIdentities" and "cookies" permissions are used only when the user saves a roll number and password in the popup: the extension checks them by signing in once on FLEX's sign-in page inside a temporary container (its own cookie jar, so the user's real FLEX session isn't touched), in a minimized window, and then deletes that container and its cookies. No other container or cookie is read or changed.
