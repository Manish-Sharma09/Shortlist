# Shortlist: Job Hunt Copilot

A free Chrome extension for job seekers on **LinkedIn** and **Naukri**.

- **Save jobs in one click** into a tracker (Saved → Applied → Interview → Offer → Closed)
- **Resume match score** for every job: which skills you have and which are missing
- **Red flags**: stale posts, reposts, agency posts for an unnamed client, fee or deposit scams, 500+ applicants, companies you chose to skip
- **Fit checks** against your experience, minimum salary (LPA) and preferred cities
- **Auto-marks LinkedIn applications**: when LinkedIn shows a job as applied ("Applied 3 days ago", or right after you finish Easy Apply), Shortlist saves it as Applied, dated when LinkedIn says. It never moves a job backwards, and leaves alone a job you moved back to Saved yourself
- **Import your LinkedIn applications**: click *Import jobs you applied to on LinkedIn* in the popup (or open My jobs → Applied). Shortlist reads the applied jobs on screen and imports them in one click; after that, each page of the list is imported as you move to it. Imported jobs get their description and match score the first time you open them
- **Follow-up reminders**: moving a job to Applied sets a follow-up one week later; the toolbar badge counts follow-ups due
- **Duplicate detection** when the same role appears on both sites
- **CSV export**

No servers, no API keys, no paid services. Everything is stored in the browser (`chrome.storage.local`). The extension only reads the LinkedIn or Naukri page you are already looking at. It never applies to jobs or clicks anything for you.

This repo also includes **[email-alerts/](./email-alerts/)**, a free Google Apps Script that collects your LinkedIn and Naukri job alert emails into a Google Sheet, removes duplicates, applies your filters and sends one daily digest. See its README for the 5-minute setup.

## Run it

```bash
npm install
npm run build        # production build → .output/chrome-mv3
```

Load it in Chrome:

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and pick the `.output/chrome-mv3` folder
4. The profile page opens. Upload your resume as a PDF, or paste the text.
5. Open any job on LinkedIn or Naukri. A green tab appears on the right edge. Click it.

While developing, run `npm run dev`. It rebuilds on every change into `.output/chrome-mv3-dev`. If it can't open Chrome by itself (recent Chrome versions block that), load the `.output/chrome-mv3-dev` folder unpacked as above. It reloads automatically.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Unit tests for matching, parsing, red flags and page reading |
| `npm run compile` | Type check |
| `npm run zip` | Zip for the Chrome Web Store |
| `node scripts/make-icons.mjs` | Redraw the toolbar icons |

## Project layout

```
entrypoints/
  content/       In-page panel on LinkedIn and Naukri (React in a shadow root)
  dashboard/     Tracker and profile pages (opened from the popup)
  popup/         Toolbar popup: counts and follow-ups due
  background.ts  Opens the dashboard, keeps the follow-up badge current
lib/
  extract/       Reads job details from the page (one file per site)
  skills.ts      Skill dictionary used for matching. Add skills here
  match.ts       Resume ↔ job scoring
  checks.ts      Red flags and fit checks
  text.ts        Parsers for posted dates, applicants, experience, Indian salary formats
  storage.ts     chrome.storage helpers
tests/           Vitest tests
```

## When a site changes its layout

LinkedIn and Naukri rename their CSS classes from time to time. If the panel says it can't read a job, or a field is missing:

1. Open the job, right-click the field (title, company, description…) and choose **Inspect**
2. Add the new selector to the top of the matching list in `lib/extract/linkedin.ts` or `lib/extract/naukri.ts`
3. Add a test case in `tests/extract.test.ts`

The readers already fall back to the page's JSON-LD job data and to the "About the job" heading, and you can edit the title and company in the panel before saving.
