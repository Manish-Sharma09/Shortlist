# Shortlist Email Alerts

Turns your LinkedIn and Naukri job alert emails into one clean Google Sheet and one daily email.

- Every hour it reads new job alert emails in your Gmail and pulls out each job: title, company, city, experience, salary and posted date
- It removes duplicates, including the same role posted on both LinkedIn and Naukri
- It applies your filters: title keywords, cities, minimum salary, experience and companies to skip
- It flags recruitment agencies and posts older than 30 days
- Once a day it emails you a digest of the new jobs. Each title links straight to the job.

It is free. It runs as a Google Apps Script inside your own Google account: no server, no API keys, and nothing is sent to any other service.

## Set it up (about 5 minutes)

Use the Google account that **receives** your LinkedIn and Naukri job alerts.

1. Go to [sheets.new](https://sheets.new) to create a new Google Sheet. Name it something like *Job alerts*.
2. In the sheet, open **Extensions → Apps Script**.
3. Delete the sample code in `Code.gs`. Paste in everything from [`Code.gs`](./Code.gs) in this folder, then press **Ctrl/Cmd + S** to save.
4. Click **Project Settings** (the gear icon) and set **Time zone** to *(GMT+05:30) India Standard Time*.
5. Back in the **Editor**, pick `setup` from the function menu at the top and click **Run**.
6. Google asks for permission. Click **Review permissions** and choose your account. You'll see *"Google hasn't verified this app"*: click **Advanced → Go to (your project name)**, then **Allow**. Every personal Apps Script shows this warning. It means the script is yours, not a published app.
7. Go back to the sheet. You now have **Jobs**, **Settings** and **Log** tabs, and the first jobs from the last 7 days of alerts. Reload the sheet to see the **Shortlist** menu.

Then open the **Settings** tab and fill in what you want:

| Setting | Example |
|---|---|
| Keep titles with any of | `react, frontend, ui developer` |
| Skip titles with any of | `intern, senior staff, principal` |
| Preferred cities | `Bengaluru, Pune` (remote jobs are always kept) |
| Companies to skip | `Acme, Example Corp` |
| Skip recruitment agencies | `Yes` / `No` |
| Minimum salary (LPA) | `12` |
| My years of experience | `3` |
| Send the daily digest to | your email (empty = no digest) |
| Digest time (hour, 0–23) | `8` for 8 AM. After changing it, run **Shortlist → Set up** again |
| Archive alert emails after reading | `Yes` keeps your inbox clean |

Filters apply to new emails. Jobs already in the sheet stay.

## Get more alerts in

The sheet is only as good as the alerts you receive:

- **LinkedIn**: search for a role, turn on **Set alert**, and choose daily emails. Create one alert per role or city you care about.
- **Naukri**: create job alerts from the Naukri jobs page. Naukri's recommended-jobs emails are read too.

## Using it every day

- Open the digest email, or the **Jobs** tab.
- Set **Status** to *Interested*, *Applied* or *Skipped*. Rows change colour. The digest only includes jobs still marked *New*.
- Click a job title to open it. With the Shortlist Chrome extension installed, the job page shows your resume match and red flags, and you can save it to your tracker.

## What the permissions are for

| Google asks to… | Used for |
|---|---|
| Read, compose, send and permanently delete all your email | Finding LinkedIn and Naukri alert emails, and archiving them if you turn that on. Google only offers this broad permission to Apps Script's Gmail service; the code searches only those two senders and never deletes anything. You can check this in `Code.gs` |
| Send email as you | Sending the digest to you |
| See and edit this spreadsheet | Writing jobs into the sheet |
| Run when you're not present | The hourly check and the daily digest |

To stop it, open **Extensions → Apps Script → Triggers** (clock icon) and delete both triggers, or delete the sheet.

Free usage limits on a personal Google account are far above what this needs: about 24 short runs a day and 1 email a day.

## If jobs are missing

LinkedIn and Naukri change their email layouts from time to time. The **Log** tab lists every check. If the **Emails with no jobs found** column shows subjects, the parser couldn't read those emails.

To fix it, open one of those emails in Gmail, choose **⋮ → Download message**, and use the `.eml` file to update `parseCards` in `Code.gs`. Add the email as a test case in `tests/email-alerts.test.ts`, then paste the updated `Code.gs` into Apps Script.

## Sharing it

Once your sheet works, **File → Make a copy** creates a copy that includes the script. Friends can use that copy and run `setup` in their own account. Their data stays in their account.

## Developing

`Code.gs` is plain JavaScript so it can be pasted straight into Apps Script. The tests load it in a Node sandbox:

```bash
npm test                                   # all tests
npx vitest run tests/email-alerts          # just the email alerts
```

- `tests/email-alerts.test.ts` covers parsing, filters, duplicate detection and digest safety.
- `tests/email-alerts.flow.test.ts` runs setup, the hourly check and the digest against in-memory stand-ins for Sheets, Gmail and Mail.

If you use [clasp](https://github.com/google/clasp), `appsscript.json` here is the matching manifest.
