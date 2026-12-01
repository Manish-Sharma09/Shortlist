/// <reference types="node" />
// Runs setup → hourly check → digest end to end against in-memory fakes of the
// Apps Script services, to catch wiring mistakes before anyone pastes the script.
import fs from 'node:fs';
import vm from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';

const code = fs.readFileSync(new URL('../email-alerts/Code.gs', import.meta.url), 'utf8');
const fixtures = fs.readFileSync(new URL('./email-alerts.test.ts', import.meta.url), 'utf8');
const LINKEDIN_HTML = fixtures.match(/const LINKEDIN_HTML = `([\s\S]*?)`;/)![1]!;
const NAUKRI_HTML = fixtures.match(/const NAUKRI_HTML = `([\s\S]*?)`;/)![1]!;

/** Any method not defined returns the object itself, so builder chains just work. */
function chainable<T extends object>(base: T): T {
  const proxy: any = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return (target as any)[prop];
      return () => proxy;
    },
  });
  return proxy;
}

class FakeSheet {
  data: unknown[][] = [];
  constructor(public name: string) {}
  getName() { return this.name; }
  getLastRow() { return this.data.length; }
  appendRow(row: unknown[]) { this.data.push([...row]); }
  insertRowAfter(i: number) { this.data.splice(i, 0, []); }
  deleteRows(start: number, n: number) { this.data.splice(start - 1, n); }
  setFrozenRows() {}
  setColumnWidth() {}
  hideColumns() {}
  setConditionalFormatRules() {}
  getConditionalFormatRules() { return []; }
  getRange(r: number | string, c = 1, nr = 1, nc = 1): any {
    if (typeof r === 'string') return chainable({});
    const sheet = this;
    return chainable({
      setValues(v: unknown[][]) {
        v.forEach((row, i) => {
          const target = (sheet.data[r - 1 + i] ??= []);
          row.forEach((cell, j) => (target[c - 1 + j] = cell));
        });
        return this;
      },
      getValues() {
        return Array.from({ length: nr }, (_, i) =>
          Array.from({ length: nc }, (_, j) => sheet.data[r - 1 + i]?.[c - 1 + j] ?? ''),
        );
      },
      setRichTextValues(v: { text: string }[][]) {
        v.forEach((row, i) => row.forEach((cell, j) => ((sheet.data[r - 1 + i] ??= [])[c - 1 + j] = cell.text)));
        return this;
      },
      sort({ column, ascending }: { column: number; ascending: boolean }) {
        const rows = sheet.data.slice(r - 1, r - 1 + nr);
        const val = (x: unknown) => (x instanceof Object && 'getTime' in (x as any) ? (x as Date).getTime() : (x as number));
        rows.sort((a, b) => (val(a[column - 1]) - val(b[column - 1])) * (ascending ? 1 : -1));
        sheet.data.splice(r - 1, nr, ...rows);
        return this;
      },
    });
  }
}

function makeServices() {
  const sheets: FakeSheet[] = [new FakeSheet('Sheet1')];
  const props: Record<string, string> = {};
  const sent: { to: string; subject: string; htmlBody: string }[] = [];
  const archived: string[] = [];
  const messages: { id: string; date: number; from: string; html: string; subject: string }[] = [];

  const ss = {
    getSheetByName: (n: string) => sheets.find((s) => s.name === n) ?? null,
    insertSheet(n: string, index?: number) {
      const s = new FakeSheet(n);
      index === 0 ? sheets.unshift(s) : sheets.push(s);
      return s;
    },
    getSheets: () => sheets,
    deleteSheet: (s: FakeSheet) => sheets.splice(sheets.indexOf(s), 1),
    getUrl: () => 'https://docs.google.com/spreadsheets/d/test',
    toast() {},
  };

  const services = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      getUi: () => chainable({}),
      newConditionalFormatRule: () => chainable({ build: () => ({}) }),
      newDataValidation: () => chainable({ build: () => ({}) }),
      newRichTextValue() {
        const v = { text: '', url: '' };
        const b: any = chainable({
          setText: (t: string) => ((v.text = t), b),
          setLinkUrl: (u: string) => ((v.url = u), b),
          build: () => ({ ...v }),
        });
        return b;
      },
    },
    GmailApp: {
      search(query: string, start: number, max: number) {
        const after = Number(query.match(/after:(\d+)/)![1]) * 1000;
        return messages
          .filter((m) => m.date > after)
          .slice(start, start + max)
          .map((m) => ({
            getMessages: () => [
              {
                getDate: () => new Date(m.date),
                getFrom: () => m.from,
                getBody: () => m.html,
                getPlainBody: () => '',
                getSubject: () => m.subject,
              },
            ],
            moveToArchive: () => archived.push(m.id),
          }));
      },
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props[k] ?? null,
        setProperty: (k: string, v: string) => (props[k] = v),
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'me@example.com' }) },
    MailApp: { sendEmail: (m: { to: string; subject: string; htmlBody: string }) => sent.push(m) },
    ScriptApp: {
      getProjectTriggers: () => [],
      deleteTrigger() {},
      newTrigger: () => chainable({}),
    },
  };

  const ctx: Record<string, any> = { ...services };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return { gs: ctx, sheets, props, sent, archived, messages, ss };
}

describe('email alerts end to end', () => {
  let env: ReturnType<typeof makeServices>;
  const now = Date.now();

  beforeEach(() => {
    env = makeServices();
    env.messages.push(
      { id: 'li1', date: now - 3 * 3600_000, from: 'jobalerts-noreply@linkedin.com', html: LINKEDIN_HTML, subject: 'LinkedIn alert' },
      { id: 'nk1', date: now - 2 * 3600_000, from: 'Naukri <naukrialerts@naukri.com>', html: NAUKRI_HTML, subject: 'Naukri alert' },
      { id: 'old', date: now - 30 * 86400_000, from: 'jobalerts-noreply@linkedin.com', html: LINKEDIN_HTML, subject: 'Too old' },
    );
  });

  const jobsSheet = () => env.sheets.find((s) => s.name === 'Jobs')!;
  const settingsSheet = () => env.sheets.find((s) => s.name === 'Settings')!;
  const logSheet = () => env.sheets.find((s) => s.name === 'Log')!;

  it('sets up the sheets and imports both emails once', () => {
    env.gs.setup();

    expect(env.sheets.map((s) => s.name)).toEqual(['Jobs', 'Settings', 'Log']);
    expect(settingsSheet().data.find((r) => r[0] === 'Send the daily digest to')?.[1]).toBe('me@example.com');

    const rows = jobsSheet().data.slice(1);
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r[2])).toEqual(
      expect.arrayContaining(['Senior Frontend Engineer', 'Frontend Developer', 'UI Engineer']),
    );
    // Newest email first, every row starts as New, agency flagged.
    expect(rows[0]![1]).toBe('Naukri');
    expect(rows.every((r) => r[8] === 'New')).toBe(true);
    expect(rows.find((r) => r[3] === 'TalentBridge Consultants')?.[9]).toBe('Recruitment agency');
    expect(logSheet().data[1]!.slice(1, 6)).toEqual([2, 6, 6, 0, 0]);

    // Running again finds nothing new.
    const again = env.gs.checkEmail();
    expect(again.emails).toBe(0);
    expect(jobsSheet().data).toHaveLength(7);
  });

  it('skips jobs already in the sheet when they appear in a later email', () => {
    env.gs.setup();
    env.messages.push({ id: 'li2', date: Date.now() + 1000, from: 'jobalerts-noreply@linkedin.com', html: LINKEDIN_HTML, subject: 'Repeat' });
    const stats = env.gs.checkEmail();
    expect(stats).toMatchObject({ emails: 1, found: 3, added: 0, duplicates: 3 });
  });

  it('applies filters from the Settings sheet', () => {
    env.gs.ensureSheets_(env.ss);
    const row = settingsSheet().data.find((r) => r[0] === 'Preferred cities')!;
    row[1] = 'Pune';
    const stats = env.gs.checkEmail();
    // Remote LinkedIn job and the Pune Naukri job survive; the rest are elsewhere.
    expect(stats).toMatchObject({ found: 6, added: 2, filtered: 4 });
    expect(jobsSheet().data.slice(1).map((r) => r[2]).sort()).toEqual(['React Developer – Remote', 'React.js Developer']);
  });

  it('emails one digest of new jobs, then nothing until more arrive', () => {
    env.gs.setup();
    expect(env.gs.sendDigest()).toBe(6);
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]).toMatchObject({ to: 'me@example.com', subject: '6 new jobs from LinkedIn and Naukri' });
    expect(env.sent[0]!.htmlBody).toContain('https://www.linkedin.com/jobs/view/4012345678/');
    expect(env.sent[0]!.htmlBody).toContain('Check before applying');

    expect(env.gs.sendDigest()).toBe(0);
    expect(env.sent).toHaveLength(1);
  });

  it('archives processed emails when asked', () => {
    env.gs.ensureSheets_(env.ss);
    settingsSheet().data.find((r) => r[0] === 'Archive alert emails after reading')![1] = 'Yes';
    env.gs.checkEmail();
    expect(env.archived.sort()).toEqual(['li1', 'nk1']);
  });
});
