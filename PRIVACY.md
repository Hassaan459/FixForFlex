# FixForFlex privacy policy

_Last updated: 20 December 2026_

FixForFlex is an unofficial browser extension made by a student for the FAST-NUCES FLEX student portal (flexstudent.nu.edu.pk). It is not made, endorsed or run by FAST-NUCES.

**Nothing you enter or see in FLEX is sent to the developer or to anyone else.** FLEX data stays in your browser's extension storage. If you answer the Android app survey, your answer is sent to the survey service.

## What it stores on your device

| What | When | Why |
|---|---|---|
| Your FLEX roll number and password | Only if you tick **Remember me** on FLEX's sign-in page, or save them for **Notifications** in the toolbar popup | To sign you back in to FLEX when FLEX ends your session |
| A copy of your marks (course, item, marks) | Only while **Notifications** is on | To notice when a mark is added or changed |
| Settings (on/off, dark mode, notifications, stay signed in) and small status flags (for example when FLEX was last seen signed in) | Always | To remember your choices |
| Android survey response and a random vote ID | When you answer the Android app survey | To retry safely and hide the survey after your response is recorded |

Your password is never shown, logged or sent anywhere except typed into FLEX's own sign-in page. Untick Remember me, press Logout on FLEX, or press Remove in the popup and it is deleted. Removing the extension deletes everything it stored.

## What it sends, and to whom

FixForFlex talks to FLEX itself (https://flexstudent.nu.edu.pk), the same way your browser does when you use FLEX:

- It loads FLEX pages (for example your marks page) to show extra information and, if you turned it on, to check for new marks.
- While you are signed in, it loads a FLEX page every 5 minutes so FLEX doesn't sign you out.
- If your session has ended and you chose Remember me or saved your sign-in, it types your roll number and password into FLEX's sign-in page.

When you answer the Android app survey, FixForFlex sends your choice and a randomly generated vote ID to the survey service hosted on Cloudflare. The service stores those two values to count responses and avoid counting a retried vote twice. Its results page shows aggregate counts. The survey request contains no FLEX roll number, password or marks.

FixForFlex does not use analytics, ads or trackers.

(Copies downloaded as a zip from GitHub, not from a store, also check GitHub once a day for a newer version. That is an anonymous request that carries nothing about you. Store copies don't do this; the store updates them.)

## Sharing and selling

FixForFlex does not sell your data. Survey responses are used to measure interest in an Android app.

## Contact

Questions or problems: open an issue at https://github.com/Hassaan459/FixForFlex/issues
