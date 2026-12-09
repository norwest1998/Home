# SMMC Home

Static web pages for SMMC club administration, member tools and racing results.

## Pages

| Area | Files |
|---|---|
| Landing / login | `index.html`, `login.html` |
| Admin portal | `admin.html`, `userManagement.html`, `memberManagement.html`, `applications.html`, `auditLog.html`, `systemHealth.html` |
| Content | `calendarManagement.html`, `documentManagement.html`, `emailManagement.html`, `mediaManagement.html`, `notes.html`, `Noticeboard-widget.html` |
| Racing | `racingManagement.html`, `resultsManagement.html`, `captureResults.html`, `captureFirestore.html`, `liveResults.html`, `matchRacing.html`, `memberRaceStats.html`, `seriesRegistration.html`, `weeblyLive.html` |
| Committee | `nominations.html`, `vote.html` |
| Help | `Capture_Result_User_Manual.html` |

## Shared code

- `nav.html` / `nav.js` – top navigation; admin page list is `DOMAINS` in `nav.js`.
- `shared.js`, `theme.css` – common helpers and styles.
- `access.js`, `auditLog.js`, `memberStatsModal.js`, `racingScores.js` – feature modules.
- `firebaseConfig.js` – public Firebase web config (data protected by security rules).
- `appsscript.json` – Apps Script manifest (Australia/Sydney, V8).
- `images/` – logos and class images.

Backend Apps Script projects live in the `smmc-AI` repository.
