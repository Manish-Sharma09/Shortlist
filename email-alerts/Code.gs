/**
 * Shortlist Email Alerts
 *
 * Reads LinkedIn and Naukri job alert emails from your Gmail, pulls out every job,
 * removes duplicates, applies your filters, adds new jobs to this Google Sheet and
 * emails you one daily digest.
 *
 * Runs free on your own Google account. Nothing is sent to any other service.
 * Setup steps: see README.md next to this file.
 *
 * Email content is untrusted input: it is parsed as text only, and cells are written
 * so that nothing from an email can become a spreadsheet formula.
 */

// ─────────────────────────────── Configuration ───────────────────────────────

const SHEET_JOBS = 'Jobs';
const SHEET_SETTINGS = 'Settings';
const SHEET_LOG = 'Log';

const SENDER_QUERY =
  'from:(jobalerts-noreply@linkedin.com OR jobs-listings@linkedin.com OR jobs-noreply@linkedin.com OR naukri.com)';

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 100;
const MAX_THREADS = 500;
const DIGEST_LIMIT = 60;
const LOG_ROWS_KEPT = 300;

const STATUSES = ['New', 'Interested', 'Applied', 'Skipped'];

const JOB_HEADERS = [
  'Found on', 'Source', 'Title', 'Company', 'Location', 'Experience', 'Salary',
  'Posted', 'Status', 'Flags', 'Notes', 'Link', 'Key',
];
const COL = {
  found: 1, source: 2, title: 3, company: 4, location: 5, experience: 6, salary: 7,
  posted: 8, status: 9, flags: 10, notes: 11, link: 12, key: 13,
};

const SETTINGS = [
  { id: 'include', label: 'Keep titles with any of', value: '',
    note: 'Comma separated, e.g. react, frontend, ui developer. Leave empty to keep every title.' },
  { id: 'exclude', label: 'Skip titles with any of', value: 'intern, internship, trainee',
    note: 'Comma separated. Checked after the line above.' },
  { id: 'cities', label: 'Preferred cities', value: '',
    note: 'e.g. Bengaluru, Pune. Jobs in other cities are skipped; remote jobs are always kept. Leave empty for any city.' },
  { id: 'skipCompanies', label: 'Companies to skip', value: '',
    note: 'Comma separated.' },
  { id: 'skipAgencies', label: 'Skip recruitment agencies', value: 'No',
    note: 'Yes skips companies whose name looks like a staffing or placement agency. No keeps them with a flag.' },
  { id: 'minSalary', label: 'Minimum salary (LPA)', value: '',
    note: 'Skips jobs whose listed salary tops out below this. Jobs without a salary are kept.' },
  { id: 'years', label: 'My years of experience', value: '',
    note: 'Skips jobs that ask for more than 2 years above this.' },
  { id: 'digestTo', label: 'Send the daily digest to', value: '',
    note: 'Your email address. Leave empty to turn the digest off.' },
  { id: 'digestHour', label: 'Digest time (hour, 0–23)', value: 8,
    note: 'Uses the time zone in Apps Script project settings. After changing it, run Shortlist → Set up again.' },
  { id: 'archive', label: 'Archive alert emails after reading', value: 'No',
    note: 'Yes moves processed alert emails out of your inbox. They stay searchable in All Mail.' },
  { id: 'firstRunDays', label: 'First run: read alerts from the last N days', value: 7,
    note: 'Only used the first time Shortlist checks your email.' },
];

// ─────────────────────────────── Menu & triggers ───────────────────────────────

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Shortlist')
    .addItem('Set up (run this first)', 'setup')
    .addItem('Check alert emails now', 'checkEmailNow')
    .addItem('Send digest now', 'sendDigestNow')
    .addToUi();
}

/** Creates the sheets, schedules the hourly check and daily digest, then runs a first check. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheets_(ss);
  const settings = readSettings_(ss);
  installTriggers_(settings.digestHour);
  const stats = checkEmail();
  const added = stats ? stats.added : 0;
  ss.toast(
    'Added ' + added + ' jobs. Shortlist now checks your email every hour' +
      (settings.digestTo ? ' and sends a digest daily at ' + settings.digestHour + ':00.' : '.'),
    'Shortlist is set up',
    15
  );
}

function checkEmailNow() {
  const stats = checkEmail();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!stats) {
    ss.toast('A check is already running. Try again in a minute.', 'Shortlist');
    return;
  }
  ss.toast(
    'Read ' + stats.emails + ' emails. Added ' + stats.added + ' new jobs, skipped ' +
      stats.filtered + ' by your filters and ' + stats.duplicates + ' already in the sheet.',
    'Shortlist',
    10
  );
}

function sendDigestNow() {
  const sent = sendDigest();
  SpreadsheetApp.getActiveSpreadsheet().toast(
    sent ? 'Sent a digest with ' + sent + ' jobs.' : 'No new jobs since the last digest, so nothing was sent.',
    'Shortlist'
  );
}

function installTriggers_(hour) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['checkEmail', 'sendDigest'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('checkEmail').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('sendDigest').timeBased().everyDays(1).atHour(hour).create();
}

// ─────────────────────────────── Main jobs ───────────────────────────────

/** Reads new alert emails and adds their jobs to the Jobs sheet. Runs hourly. */
function checkEmail() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return null;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSheets_(ss);
    const settings = readSettings_(ss);
    const props = PropertiesService.getScriptProperties();
    const lastSeen = Number(props.getProperty('lastMessageTime')) || 0;
    const since = lastSeen || Date.now() - settings.firstRunDays * DAY_MS;
    const query = SENDER_QUERY + ' after:' + Math.floor(since / 1000);

    const sheet = ss.getSheetByName(SHEET_JOBS);
    const seen = existingKeys_(sheet);
    const stats = { emails: 0, found: 0, added: 0, duplicates: 0, filtered: 0, empty: [] };
    const rows = [];
    let newest = lastSeen;

    for (let start = 0; start < MAX_THREADS; start += PAGE_SIZE) {
      const threads = GmailApp.search(query, start, PAGE_SIZE);
      threads.forEach(function (thread) {
        let touched = false;
        thread.getMessages().forEach(function (msg) {
          const time = msg.getDate().getTime();
          if (time <= since) return;
          const from = msg.getFrom();
          if (!sourceOf(from)) return;
          newest = Math.max(newest, time);
          touched = true;
          stats.emails++;
          const jobs = parseEmail(from, msg.getBody(), msg.getPlainBody());
          if (!jobs.length) {
            stats.empty.push(msg.getSubject());
            return;
          }
          jobs.forEach(function (job) {
            stats.found++;
            const verdict = checkJob(job, settings);
            if (verdict.skip) {
              stats.filtered++;
              return;
            }
            const role = roleKey(job);
            if (seen.keys[job.key] || seen.roles[role]) {
              stats.duplicates++;
              return;
            }
            seen.keys[job.key] = true;
            seen.roles[role] = true;
            rows.push(jobToRow_(job, verdict.flags, new Date(time)));
            stats.added++;
          });
        });
        if (touched && settings.archive) thread.moveToArchive();
      });
      if (threads.length < PAGE_SIZE) break;
    }

    if (rows.length) appendJobs_(sheet, rows);
    if (newest > lastSeen) props.setProperty('lastMessageTime', String(newest));
    writeLog_(ss, stats);
    return stats;
  } finally {
    lock.releaseLock();
  }
}

/** Emails one digest of jobs found since the last digest that are still marked New. Runs daily. */
function sendDigest() {
  checkEmail();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settings = readSettings_(ss);
  if (!settings.digestTo) return 0;

  const props = PropertiesService.getScriptProperties();
  const since = Number(props.getProperty('lastDigestTime')) || 0;
  const sheet = ss.getSheetByName(SHEET_JOBS);
  const last = sheet.getLastRow();
  props.setProperty('lastDigestTime', String(Date.now()));
  if (last < 2) return 0;

  const fresh = sheet
    .getRange(2, 1, last - 1, JOB_HEADERS.length)
    .getValues()
    .map(rowToJob_)
    .filter(function (j) {
      return j.foundOn > since && j.status === 'New';
    });
  if (!fresh.length) return 0;

  MailApp.sendEmail({
    to: settings.digestTo,
    subject: digestSubject(fresh),
    htmlBody: buildDigestHtml(fresh, ss.getUrl()),
    name: 'Shortlist',
  });
  return fresh.length;
}

// ─────────────────────────────── Sheets ───────────────────────────────

function ensureSheets_(ss) {
  let jobs = ss.getSheetByName(SHEET_JOBS);
  if (!jobs) {
    jobs = ss.insertSheet(SHEET_JOBS, 0);
    jobs.getRange(1, 1, 1, JOB_HEADERS.length)
      .setValues([JOB_HEADERS])
      .setFontWeight('bold')
      .setBackground('#17694f')
      .setFontColor('#ffffff');
    jobs.setFrozenRows(1);
    [130, 80, 280, 180, 170, 100, 130, 110, 100, 190, 220, 90, 90].forEach(function (w, i) {
      jobs.setColumnWidth(i + 1, w);
    });
    jobs.hideColumns(COL.key);
    const body = jobs.getRange('A2:L');
    jobs.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=$I2="Skipped"').setFontColor('#9aa5ab').setRanges([body]).build(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=$I2="Applied"').setBackground('#e6f2ec').setRanges([body]).build(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=$I2="Interested"').setBackground('#fff6d1').setRanges([body]).build(),
    ]);
    jobs.getRange('J2:J').setFontColor('#b9770e');
  }

  let settings = ss.getSheetByName(SHEET_SETTINGS);
  if (!settings) {
    settings = ss.insertSheet(SHEET_SETTINGS);
    settings.getRange(1, 1, 1, 3).setValues([['Setting', 'Value', 'What it does']]).setFontWeight('bold');
    settings.setFrozenRows(1);
    settings.setColumnWidth(1, 300);
    settings.setColumnWidth(2, 260);
    settings.setColumnWidth(3, 560);
  }
  const labels = settings.getRange(1, 1, Math.max(settings.getLastRow(), 1), 1).getValues()
    .map(function (r) { return String(r[0]); });
  SETTINGS.forEach(function (s) {
    if (labels.indexOf(s.label) >= 0) return;
    let value = s.value;
    if (s.id === 'digestTo') value = Session.getEffectiveUser().getEmail() || '';
    settings.appendRow([s.label, value, s.note]);
    const row = settings.getLastRow();
    settings.getRange(row, 3).setWrap(true).setFontColor('#56666f');
    if (s.id === 'skipAgencies' || s.id === 'archive') {
      settings.getRange(row, 2).setDataValidation(
        SpreadsheetApp.newDataValidation().requireValueInList(['Yes', 'No'], true).build()
      );
    }
  });

  if (!ss.getSheetByName(SHEET_LOG)) {
    const log = ss.insertSheet(SHEET_LOG);
    log.getRange(1, 1, 1, 7)
      .setValues([['Checked at', 'Emails read', 'Jobs in emails', 'Added', 'Already in sheet', 'Skipped by filters', 'Emails with no jobs found']])
      .setFontWeight('bold');
    log.setFrozenRows(1);
    log.setColumnWidth(1, 150);
    log.setColumnWidth(7, 520);
  }

  const blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
}

function readSettings_(ss) {
  const sheet = ss.getSheetByName(SHEET_SETTINGS);
  const raw = {};
  if (sheet && sheet.getLastRow() > 1) {
    const byLabel = {};
    SETTINGS.forEach(function (s) { byLabel[s.label] = s.id; });
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().forEach(function (r) {
      const id = byLabel[String(r[0]).trim()];
      if (id) raw[id] = r[1];
    });
  }
  return parseSettings(raw);
}

function existingKeys_(sheet) {
  const keys = {};
  const roles = {};
  const last = sheet.getLastRow();
  if (last > 1) {
    sheet.getRange(2, 1, last - 1, JOB_HEADERS.length).getValues().forEach(function (r) {
      keys[r[COL.key - 1]] = true;
      roles[roleKey({ title: r[COL.title - 1], company: r[COL.company - 1], location: r[COL.location - 1] })] = true;
    });
  }
  return { keys: keys, roles: roles };
}

function jobToRow_(job, flags, foundOn) {
  const text = [
    sourceLabel(job.source), job.title, job.company, job.location, job.experience, job.salary,
    job.posted, 'New', flags.join(', '), '', job.url, job.key,
  ].map(safeCell);
  return [foundOn].concat(text);
}

function rowToJob_(r) {
  const found = r[COL.found - 1];
  return {
    foundOn: found instanceof Date ? found.getTime() : 0,
    source: String(r[COL.source - 1]).toLowerCase(),
    title: String(r[COL.title - 1]),
    company: String(r[COL.company - 1]),
    location: String(r[COL.location - 1]),
    experience: String(r[COL.experience - 1]),
    salary: String(r[COL.salary - 1]),
    posted: String(r[COL.posted - 1]),
    status: String(r[COL.status - 1]),
    flags: String(r[COL.flags - 1]),
    url: String(r[COL.link - 1]),
  };
}

/** Adds rows, links each title to its job, and keeps the newest jobs at the top. */
function appendJobs_(sheet, rows) {
  const start = sheet.getLastRow() + 1;
  const n = rows.length;
  sheet.getRange(start, 2, n, JOB_HEADERS.length - 1).setNumberFormat('@');
  sheet.getRange(start, 1, n, JOB_HEADERS.length).setValues(rows);
  sheet.getRange(start, COL.found, n, 1).setNumberFormat('dd mmm yyyy, hh:mm');
  sheet.getRange(start, COL.title, n, 1).setRichTextValues(
    rows.map(function (r) {
      const link = String(r[COL.link - 1]);
      // Rich text is never read as a formula, so the protective apostrophe can go.
      const title = SpreadsheetApp.newRichTextValue().setText(String(r[COL.title - 1]).replace(/^'/, ''));
      return [/^https:\/\//.test(link) ? title.setLinkUrl(link).build() : title.build()];
    })
  );
  const last = sheet.getLastRow();
  sheet.getRange(2, COL.status, last - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build()
  );
  sheet.getRange(2, 1, last - 1, JOB_HEADERS.length).sort({ column: COL.found, ascending: false });
}

function writeLog_(ss, stats) {
  const log = ss.getSheetByName(SHEET_LOG);
  log.insertRowAfter(1);
  log.getRange(2, 1, 1, 7).setValues([[
    new Date(), stats.emails, stats.found, stats.added, stats.duplicates, stats.filtered,
    safeCell(stats.empty.slice(0, 5).join(' | ')),
  ]]);
  log.getRange(2, 1).setNumberFormat('dd mmm yyyy, hh:mm');
  if (log.getLastRow() > LOG_ROWS_KEPT + 1) {
    log.deleteRows(LOG_ROWS_KEPT + 2, log.getLastRow() - LOG_ROWS_KEPT - 1);
  }
}

/** Text from emails must never turn into a formula. */
function safeCell(v) {
  const s = v == null ? '' : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// ─────────────────────────────── Settings parsing ───────────────────────────────

function parseSettings(raw) {
  function str(v) { return v == null ? '' : String(v); }
  function list(v) {
    return str(v).split(/[,\n]/).map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
  }
  function num(v) {
    const n = parseFloat(str(v).trim());
    return isNaN(n) ? null : n;
  }
  function yes(v) { return /^(y|yes|true|1)$/i.test(str(v).trim()); }
  const hour = num(raw.digestHour);
  return {
    include: list(raw.include),
    exclude: list(raw.exclude),
    cities: list(raw.cities).map(canonicalCity),
    skipCompanies: list(raw.skipCompanies),
    skipAgencies: yes(raw.skipAgencies),
    minSalary: num(raw.minSalary),
    years: num(raw.years),
    digestTo: str(raw.digestTo).trim(),
    digestHour: hour == null ? 8 : Math.min(23, Math.max(0, Math.round(hour))),
    archive: yes(raw.archive),
    firstRunDays: num(raw.firstRunDays) || 7,
  };
}

// ─────────────────────────────── Filters ───────────────────────────────

const AGENCY_NAME =
  /\b(consultan(ts|cy)|consulting|placements?|staffing|manpower|recruit(ment|ers|ing)|hr (solutions|services|consultants?)|talent (solutions|hunt|bridge)|search partners|job (hub|point|zone))\b/i;
const KNOWN_EMPLOYERS =
  /\b(tata consultancy|tcs|boston consulting|bcg|deloitte|kpmg|accenture|capgemini|mckinsey|bain|ernst|ey|pwc|pricewaterhouse|cognizant|infosys|wipro|hcl|tech mahindra|ibm|genpact|zs associates)\b/i;

function isAgency(company) {
  return AGENCY_NAME.test(company || '') && !KNOWN_EMPLOYERS.test(company || '');
}

/** Returns { skip: reason } or { flags: [...] }. */
function checkJob(job, s) {
  const title = (job.title || '').toLowerCase();
  if (s.include.length && !s.include.some(function (k) { return title.indexOf(k) >= 0; })) return { skip: 'title' };
  if (s.exclude.some(function (k) { return title.indexOf(k) >= 0; })) return { skip: 'title' };

  const company = normalizeCompany(job.company || '');
  if (company && s.skipCompanies.some(function (c) {
    const n = normalizeCompany(c);
    return n && company.indexOf(n) >= 0;
  })) return { skip: 'company' };

  const agency = isAgency(job.company);
  if (agency && s.skipAgencies) return { skip: 'agency' };

  if (s.cities.length && job.location && !isRemote(job.location)) {
    const place = normalizePlace(job.location);
    if (!s.cities.some(function (c) { return place.indexOf(c) >= 0; })) return { skip: 'city' };
  }

  const pay = parseSalaryLpa(job.salary);
  if (s.minSalary && pay && pay.max < s.minSalary) return { skip: 'salary' };

  const exp = parseExperience(job.experience);
  if (s.years != null && exp && exp.min > s.years + 2) return { skip: 'experience' };

  const flags = [];
  if (agency) flags.push('Recruitment agency');
  const days = parsePostedDays(job.posted);
  if (days != null && days >= 30) flags.push('Posted 30+ days ago');
  return { flags: flags };
}

// ─────────────────────────────── Places ───────────────────────────────

const CITY_ALIASES = {
  bangalore: 'bengaluru', bengaluru: 'bengaluru', gurgaon: 'gurugram', gurugram: 'gurugram',
  bombay: 'mumbai', 'navi mumbai': 'mumbai', 'new delhi': 'delhi', 'delhi ncr': 'delhi', ncr: 'delhi',
  calcutta: 'kolkata', madras: 'chennai', trivandrum: 'thiruvananthapuram', mysore: 'mysuru',
  cochin: 'kochi', baroda: 'vadodara', vizag: 'visakhapatnam', poona: 'pune',
};

const PLACES = [
  'bengaluru', 'mumbai', 'pune', 'hyderabad', 'chennai', 'delhi', 'gurugram', 'noida', 'kolkata',
  'ahmedabad', 'jaipur', 'kochi', 'chandigarh', 'indore', 'coimbatore', 'thiruvananthapuram', 'nagpur',
  'lucknow', 'bhubaneswar', 'mysuru', 'vadodara', 'surat', 'visakhapatnam', 'thane', 'ghaziabad',
  'faridabad', 'mohali', 'goa', 'mangaluru', 'mangalore', 'bhopal', 'patna', 'ranchi', 'dehradun',
  'karnataka', 'maharashtra', 'telangana', 'tamil nadu', 'haryana', 'uttar pradesh', 'west bengal',
  'gujarat', 'kerala', 'rajasthan', 'punjab', 'odisha', 'andhra pradesh', 'madhya pradesh', 'india',
];

function canonicalCity(c) {
  const k = String(c).trim().toLowerCase();
  return CITY_ALIASES[k] || k;
}

function normalizePlace(location) {
  let s = ' ' + String(location || '').toLowerCase() + ' ';
  Object.keys(CITY_ALIASES)
    .sort(function (a, b) { return b.length - a.length; })
    .forEach(function (alias) {
      s = s.replace(new RegExp('([^a-z])' + alias + '(?=[^a-z])', 'g'), '$1' + CITY_ALIASES[alias]);
    });
  return s.trim();
}

function isRemote(location) {
  return /\b(remote|work from home|wfh|anywhere)\b/i.test(location || '');
}

const LOCATION_HINT = /\b(india|remote|hybrid|on-?site|work from home|wfh)\b/i;

function looksLikeLocation(part) {
  if (LOCATION_HINT.test(part)) return true;
  const pieces = String(part).toLowerCase().split(/,|\/| - |\(|\)/).map(function (x) { return x.trim(); }).filter(Boolean);
  return pieces.length > 0 && pieces.every(function (p) {
    return PLACES.indexOf(canonicalCity(p)) >= 0;
  });
}

// ─────────────────────────────── Email parsing ───────────────────────────────

const LINK_OPEN = '\u27e6';
const LINK_CLOSE = '\u27e7';

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '', zwj: '', shy: '',
  middot: '·', bull: '•', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  hellip: '…', copy: '©', reg: '®', trade: '™', rarr: '→', raquo: '»',
};

function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, code) {
    const c = code.toLowerCase();
    if (c.charAt(0) === '#') {
      const n = c.charAt(1) === 'x' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
      return isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, c) ? ENTITIES[c] : m;
  });
}

function cleanLine(s) {
  return String(s)
    .replace(/[\u00ad\u034f\u180e\u200b-\u200f\u2028\u2029\u2060-\u2064\ufeff]/g, '')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}

/**
 * Flattens email HTML into text lines. Each link becomes a marker "[[url]]" (using ⟦ ⟧ brackets) placed
 * just before its text, so we know which lines belong to which job link.
 */
function htmlToLines(html) {
  let s = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = s.replace(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi, function (m, dq, sq) {
    const href = decodeEntities(dq != null ? dq : sq || '').replace(/[\u27e6\u27e7\s]/g, '');
    return '\n' + LINK_OPEN + href + LINK_CLOSE;
  });
  s = s
    .replace(/<\/a\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|td|th|li|h[1-6]|table|tbody|thead|section|center|ul|ol)\s*>/gi, '\n')
    .replace(/<(p|div|tr|li|h[1-6]|table|ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(s).split('\n').map(cleanLine).filter(Boolean);
}

function sourceOf(from) {
  const f = String(from || '').toLowerCase();
  if (/linkedin\.com/.test(f)) return 'linkedin';
  if (/naukri\.com/.test(f)) return 'naukri';
  return null;
}

function sourceLabel(source) {
  return source === 'linkedin' ? 'LinkedIn' : source === 'naukri' ? 'Naukri' : source;
}

function safeDecode(s) {
  let out = String(s);
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(out);
      if (next === out) break;
      out = next;
    } catch (e) {
      break;
    }
  }
  return out;
}

const NAUKRI_NAV =
  /unsub|settings|preference|mnjuser\/(profile|homepage|inbox)|\/login|alert|privacy|terms|help|feedback|play\.google|apps\.apple|facebook|twitter|linkedin|youtube|instagram|mailto:|resdex|naukri360|course/i;

/**
 * Turns a link into a job reference.
 * Returns { source, id, url } (id may be null for Naukri tracking links), or null if it isn't a job.
 */
function jobRef(href, source) {
  const u = safeDecode(href);
  const li = u.match(/linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^\/?#\s]*?-)?(\d{6,})/i);
  if (li) return { source: 'linkedin', id: li[1], url: 'https://www.linkedin.com/jobs/view/' + li[1] + '/' };
  if (source === 'linkedin') return null;

  const nk = u.match(/(https?:\/\/[^\s"'<>]*?naukri\.com\/job-listings-[^?\s"'<>#&]*?-(\d{8,}))/i);
  if (nk) return { source: 'naukri', id: nk[2], url: nk[1].replace(/^http:/i, 'https:') };
  const param = u.match(/[?&](?:jobid|job_id)=(\d{6,})/i);
  if (param && /naukri/i.test(u)) return { source: 'naukri', id: param[1], url: href };
  if (source === 'naukri' && /naukri/i.test(u) && !NAUKRI_NAV.test(u)) {
    return { source: 'naukri', id: null, url: href };
  }
  return null;
}

const NOISE = new RegExp(
  '^(' + [
    'view job', 'view details', 'view and apply', 'apply( now)?', 'easy apply', 'quick apply', 'save( job)?', 'saved',
    'promoted', 'actively (recruiting|hiring)', '(be an )?early applicant', 'new', 'hot job', 'top applicant',
    'urgent(ly)? hiring', 'verified', 'reviews?', '\\d+(\\.\\d+)?', '[\\d.,]+k?\\s*reviews?',
    '\\d+(\\.\\d+)?\\s*[★*]?\\s*\\(?[\\d.,]+k?\\s*reviews?\\)?',
    '\\d+\\s+(connections?|alumni|school alumni|company alumni?)\\b.*', '.*\\b(alumni|connections?) works? here.*',
    'your profile matches.*', 'you(\'re| are) a top applicant.*', '.*\\bapplicants?$', 'see how you compare.*',
    'responses managed off linkedin', '.*\\+\\d+ benefits?', 'medical insurance', 'skills?:.*', 'job highlights?',
  ].join('|') + ')$',
  'i'
);

const STOP =
  /^(see all( \d+)?( new)? jobs|see more jobs|view all( jobs)?|view more( jobs)?|show more jobs|more jobs for you|unsubscribe|manage (your )?(job )?alerts?|edit (your )?(job )?alerts?|job alert settings|you('re| are) receiving|this email was (sent|intended)|you received this|help center|privacy policy|©|get the (new )?(linkedin|naukri) app|download the app|learn why we included this)/i;

function looksLikeTitle(l) {
  return l.length >= 2 && l.length <= 120 && /[a-z]/i.test(l) && !/^https?:/i.test(l) && !NOISE.test(l) && !STOP.test(l);
}

const EXP_RE = /^(\d+(\.\d+)?\s*(-|–|to)\s*\d+(\.\d+)?\s*(yrs?|years?)|\d+\+?\s*(yrs?|years?)( of exp(erience)?)?|fresher|freshers)\b/i;
const SALARY_RE = /(lacs?|lakhs?|lpa|₹|\binr\b|\brs\.?\s?\d|not disclosed|\/yr|\/mo|per (annum|month)|p\.a\.)/i;
const POSTED_RE = /\b(ago|today|just now|yesterday|few hours)\b/i;
const EMAIL_HEADER = /(job alert|\bnew jobs?\b|jobs? (for you|matching|that match)|match(es)? your (preferences|profile)|recommended (for you|jobs)|top job picks)/i;

/** Pulls title, company, location, experience, salary and posted date out of a job card's lines. */
function cardToJob(card) {
  const lines = card.lines.map(cleanLine).filter(function (l) { return l && !NOISE.test(l); });
  let i = 0;
  while (i < lines.length && !looksLikeTitle(lines[i])) i++;
  if (i >= lines.length) return null;

  const job = {
    source: card.ref.source, id: card.ref.id, url: card.ref.url, title: lines[i],
    company: '', location: '', experience: '', salary: '', posted: '',
  };
  lines.slice(i + 1, i + 9).forEach(function (line) {
    line.split(/\s+[·•|]\s+/).forEach(function (raw) {
      const part = raw.trim();
      if (!part || NOISE.test(part)) return;
      if (!job.experience && EXP_RE.test(part)) job.experience = part;
      else if (!job.salary && SALARY_RE.test(part)) job.salary = part;
      else if (!job.posted && POSTED_RE.test(part)) job.posted = part;
      else if (!job.location && looksLikeLocation(part)) job.location = part;
      else if (!job.company && looksLikeTitle(part) && part.length <= 80) {
        job.company = part.replace(/\s*\d(\.\d)?\s*[★*]?\s*(\(?[\d.,]+k?\s*reviews?\)?)?$/i, '').trim();
      }
    });
  });
  job.key = job.id ? job.source + ':' + job.id : job.source + ':' + roleKey(job);
  return job;
}

/** Groups flattened HTML lines into job cards, one per job link. */
function parseCards(lines, source) {
  const cards = [];
  let cur = null;
  const marker = new RegExp('^' + LINK_OPEN + '([^' + LINK_CLOSE + ']*)' + LINK_CLOSE + '(.*)$');
  lines.forEach(function (line) {
    const m = line.match(marker);
    if (m) {
      const rest = cleanLine(m[2]);
      const ref = jobRef(m[1], source);
      if (ref && (ref.id || looksLikeTitle(rest))) {
        const same = cur && (ref.id ? cur.ref.id === ref.id : cur.ref.url === ref.url);
        if (same) {
          if (rest) cur.lines.push(rest);
          return;
        }
        cur = { ref: ref, lines: rest ? [rest] : [] };
        cards.push(cur);
        return;
      }
      if (cur && (STOP.test(rest) || !rest)) {
        if (STOP.test(rest)) cur = null;
        return;
      }
      if (cur && rest) cur.lines.push(rest);
      return;
    }
    if (!cur) return;
    if (STOP.test(line)) {
      cur = null;
      return;
    }
    cur.lines.push(line);
  });
  return cards.map(cardToJob).filter(Boolean);
}

/** Fallback for plain-text emails: job lines sit just above each job URL. */
function parsePlainText(text, source) {
  const lines = String(text || '').split(/\r?\n/).map(cleanLine);
  const jobs = [];
  let blockStart = 0;
  lines.forEach(function (line, i) {
    const url = line.match(/https?:\/\/\S+/);
    if (!url) return;
    const ref = jobRef(url[0], source);
    if (!ref || !ref.id) return;
    const block = lines.slice(blockStart, i).filter(function (l) {
      return l && !/^-{3,}$/.test(l) && !NOISE.test(l) && !STOP.test(l) && !EMAIL_HEADER.test(l) && !/https?:\/\//i.test(l);
    });
    blockStart = i + 1;
    const job = cardToJob({ ref: ref, lines: block.slice(-4) });
    if (job) jobs.push(job);
  });
  return jobs;
}

/** All jobs in one alert email. */
function parseEmail(from, html, text) {
  const source = sourceOf(from);
  if (!source) return [];
  let jobs = html ? parseCards(htmlToLines(html), source) : [];
  if (!jobs.length && text) jobs = parsePlainText(text, source);
  const seen = {};
  return jobs.filter(function (j) {
    if (seen[j.key]) return false;
    seen[j.key] = true;
    return true;
  });
}

// ─────────────────────────────── Keys ───────────────────────────────

function normalizeCompany(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\b(private limited|pvt\.? ltd\.?|pvt|ltd\.?|limited|inc\.?|llp|llc|corp(oration)?|co\.?|india)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeTitle(s) {
  return String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9+#]+/g, ' ').trim();
}

/** Same role, same company, same first city: treated as one job even across LinkedIn and Naukri. */
function roleKey(job) {
  const city = normalizePlace(job.location || '').split(/[,(/|-]/)[0].trim();
  return normalizeCompany(job.company) + '|' + normalizeTitle(job.title) + '|' + city;
}

// ─────────────────────────────── Text parsers (mirror lib/text.ts) ───────────────────────────────

const UNIT_DAYS = { day: 1, week: 7, month: 30, year: 365 };

function parsePostedDays(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  if (/just now|today|few hours|\bhours? ago|minutes? ago|moments? ago/.test(t)) return 0;
  if (/yesterday/.test(t)) return 1;
  let m = t.match(/(\d+)\s*\+?\s*(day|week|month|year)s?\s*ago/);
  if (m) return Number(m[1]) * UNIT_DAYS[m[2]];
  m = t.match(/\b(a|an|one)\s+(day|week|month|year)\s+ago/);
  if (m) return UNIT_DAYS[m[2]];
  return null;
}

function parseExperience(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  let m = t.match(/(\d{1,2})(?:\.\d)?\s*\+?\s*(?:-|–|to)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)/);
  if (m) return { min: Number(m[1]), max: Number(m[2]) };
  m = t.match(/(\d{1,2})\s*\+?\s*(?:years?|yrs?)/);
  if (m) return { min: Number(m[1]), max: null };
  if (/\bfreshers?\b/.test(t)) return { min: 0, max: 1 };
  return null;
}

/** Salary text → yearly range in lakhs. "12-18 Lacs P.A.", "₹15L/yr - ₹25L/yr", "25,000 - 35,000 per month". */
function parseSalaryLpa(text) {
  if (!text) return null;
  const t = String(text).toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  if (/not disclosed|unpaid|\$|usd|€|£/.test(t)) return null;
  const monthly = /p\.?\s?m\.?(\s|$)|per month|\/mo|monthly|a month/.test(t);
  const tokens = [];
  const re = /(\d+(?:\.\d+)?)\s*(crore|cr|lakhs?|lacs?|lpa|l|k)?(?![a-z])/g;
  let m;
  while ((m = re.exec(t)) && tokens.length < 2) tokens.push({ n: Number(m[1]), unit: m[2] });
  if (!tokens.length) return null;
  let lastUnit;
  tokens.forEach(function (x) { if (x.unit) lastUnit = x.unit; });
  const values = tokens.map(function (x) {
    const u = x.unit || (x.n < 1000 ? lastUnit : undefined);
    let lakhs;
    if (u === 'crore' || u === 'cr') lakhs = x.n * 100;
    else if (u && /^(lakhs?|lacs?|lpa|l)$/.test(u)) lakhs = x.n;
    else if (u === 'k') lakhs = (x.n * 1000) / 100000;
    else lakhs = x.n / 100000;
    if (monthly) lakhs *= 12;
    return Math.round(lakhs * 10) / 10;
  }).filter(function (v) { return v > 0; });
  if (!values.length) return null;
  return { min: Math.min.apply(null, values), max: Math.max.apply(null, values) };
}

// ─────────────────────────────── Digest email ───────────────────────────────

function digestSubject(jobs) {
  const sources = {};
  jobs.forEach(function (j) { sources[sourceLabel(j.source)] = true; });
  const names = Object.keys(sources).sort();
  return (jobs.length === 1 ? '1 new job' : jobs.length + ' new jobs') + ' from ' + names.join(' and ');
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function buildDigestHtml(jobs, sheetUrl) {
  const pine = '#17694f';
  const ink = '#1c2b33';
  const muted = '#56666f';
  const amber = '#9a6408';

  function item(j) {
    const facts = [sourceLabel(j.source), j.experience, j.salary, j.posted].filter(Boolean).map(escapeHtml);
    const url = /^https:\/\//.test(j.url) ? j.url : '';
    const title = url
      ? '<a href="' + escapeHtml(url) + '" style="color:' + pine + ';font-size:16px;font-weight:600;text-decoration:none">' + escapeHtml(j.title) + '</a>'
      : '<span style="color:' + ink + ';font-size:16px;font-weight:600">' + escapeHtml(j.title) + '</span>';
    return (
      '<tr><td style="padding:14px 0;border-top:1px solid #dde3e5">' + title +
      '<div style="color:' + ink + ';margin-top:2px">' + escapeHtml(j.company || 'Company not listed') +
      (j.location ? '<span style="color:' + muted + '">&nbsp;&nbsp;' + escapeHtml(j.location) + '</span>' : '') + '</div>' +
      '<div style="color:' + muted + ';font-size:13px;margin-top:4px">' + facts.join('&nbsp;&nbsp;&nbsp;') + '</div>' +
      (j.flags ? '<div style="color:' + amber + ';font-size:13px;margin-top:4px">' + escapeHtml(j.flags) + '</div>' : '') +
      '</td></tr>'
    );
  }

  const clean = jobs.filter(function (j) { return !j.flags; });
  const flagged = jobs.filter(function (j) { return j.flags; });
  const shown = clean.concat(flagged).slice(0, DIGEST_LIMIT);
  const more = jobs.length - shown.length;

  function section(title, list) {
    if (!list.length) return '';
    return (
      '<h2 style="font-size:14px;color:' + muted + ';margin:24px 0 0;font-weight:600">' + escapeHtml(title) + '</h2>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + list.map(item).join('') + '</table>'
    );
  }

  const shownClean = shown.filter(function (j) { return !j.flags; });
  const shownFlagged = shown.filter(function (j) { return j.flags; });

  return (
    '<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:' + ink + ';max-width:600px;margin:0 auto;padding:8px 16px">' +
    '<h1 style="font-size:22px;margin:8px 0 4px">' + escapeHtml(digestSubject(jobs)) + '</h1>' +
    '<p style="color:' + muted + ';margin:0">Collected from your job alert emails, with duplicates and filtered jobs removed.</p>' +
    section(flagged.length ? 'Worth a look' : 'New jobs', shownClean) +
    section('Check before applying', shownFlagged) +
    (more > 0 ? '<p style="margin:16px 0 0">' + more + ' more in your sheet.</p>' : '') +
    '<p style="margin:24px 0 0"><a href="' + escapeHtml(sheetUrl) + '" style="display:inline-block;background:' + pine +
    ';color:#ffffff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">Open your jobs sheet</a></p>' +
    '<p style="color:' + muted + ';font-size:12px;margin:20px 0 0">Mark jobs Interested, Applied or Skipped in the Status column. ' +
    'The digest only includes jobs still marked New.</p>' +
    '</div>'
  );
}
