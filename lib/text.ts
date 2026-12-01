/** Collapse whitespace but keep paragraph breaks. */
export function clean(s?: string | null): string {
  return (s ?? '')
    .replace(/ /g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function oneLine(s?: string | null): string {
  return clean(s).replace(/\s*\n\s*/g, ' ').trim();
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
  rsquo: '’',
  lsquo: '‘',
  ndash: '–',
  mdash: '—',
  bull: '•',
};

/** Turn an HTML snippet (e.g. a JSON-LD description) into readable text. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|li|ul|ol|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ');
  const decoded = withBreaks.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    const lower = code.toLowerCase();
    const named = ENTITIES[lower];
    if (named != null) return named;
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
    return m;
  });
  return clean(decoded);
}

const COMPANY_SUFFIX =
  /\b(private limited|pvt\.? ltd\.?|pvt|ltd\.?|limited|inc\.?|llp|llc|corp(oration)?|co\.?|india)\b/g;

export function normalizeCompany(s: string): string {
  return s
    .toLowerCase()
    .replace(COMPANY_SUFFIX, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();
}

/** Same role at the same company, regardless of which site it came from. */
export function dupKey(company: string, title: string): string {
  return `${normalizeCompany(company)}|${normalizeTitle(title)}`;
}

const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };

const SHORT_UNIT_DAYS: Record<string, number> = { d: 1, w: 7, wk: 7, mo: 30, y: 365, yr: 365 };

/**
 * LinkedIn's applied label: "Applied 3 days ago", "Applied 3d ago", "Applied on 12 Nov".
 * It needs the time, so job titles and companies that start with "Applied" don't count.
 */
export const APPLIED_LABEL =
  /^applied\s+(?:on\s+\S.{0,25}|(?:about\s+)?(?:\d+|an?|one)\s*(?:minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?|mos?|years?|yrs?|y)\s+ago|just now|today|yesterday|moments? ago)/i;

/** "3 days ago", "3d ago", "Reposted 2 weeks ago", "Posted: 30+ Days Ago", "Just now" → days. */
export function parsePostedDays(text?: string): number | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  if (/just now|today|few hours|\bhours? ago|minutes? ago|moments? ago|\d+\s*h(ou)?rs? ago|\b\d+\s*(?:m|mins?|h)\s+ago/.test(t)) {
    return 0;
  }
  if (/yesterday/.test(t)) return 1;
  let m = t.match(/(\d+)\s*\+?\s*(day|week|month|year)s?\s*ago/);
  if (m) return Number(m[1]) * (UNIT_DAYS[m[2] ?? ''] ?? 1);
  m = t.match(/\b(\d+)\s*\+?\s*(d|wk|w|mo|yr|y)s?\s+ago/);
  if (m) return Number(m[1]) * (SHORT_UNIT_DAYS[m[2] ?? ''] ?? 1);
  m = t.match(/\b(a|an|one)\s+(day|week|month|year)\s+ago/);
  if (m) return UNIT_DAYS[m[2] ?? ''];
  return undefined;
}

/** "Over 100 applicants", "Applicants: 500+", "1,234 applicants" → number. */
export function parseApplicants(text?: string): number | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  let m = t.match(/([\d,]+)\s*\+?\s*(applicants|applications|people clicked apply)/);
  if (m?.[1]) return Number(m[1].replace(/,/g, ''));
  m = t.match(/applicants?\s*:?\s*([\d,]+)\s*\+?/);
  if (m?.[1]) return Number(m[1].replace(/,/g, ''));
  return undefined;
}

export interface Range {
  min: number;
  max?: number;
}

/** "3-5 Yrs", "5+ years", "minimum 2 years of experience" → years. */
export function parseExperience(text?: string): Range | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  let m = t.match(/(\d{1,2})(?:\.\d)?\s*\+?\s*(?:-|–|to)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)/);
  if (m) return { min: Number(m[1]), max: Number(m[2]) };
  m = t.match(/(\d{1,2})\s*\+\s*(?:years?|yrs?)/);
  if (m) return { min: Number(m[1]) };
  m = t.match(/(?:minimum|min\.?|at\s*least)\s*(?:of\s*)?(\d{1,2})\s*(?:years?|yrs?)/);
  if (m) return { min: Number(m[1]) };
  m = t.match(/(\d{1,2})\s*(?:years?|yrs?)(?:\s+of)?(?:\s+[a-z/&-]+){0,4}\s+experience/);
  if (m) return { min: Number(m[1]) };
  m = t.match(/experience\s*(?:of|:|-)?\s*(\d{1,2})\s*(?:years?|yrs?)/);
  if (m) return { min: Number(m[1]) };
  if (/\bfreshers?\b/.test(t)) return { min: 0, max: 1 };
  return undefined;
}

/**
 * Salary text → yearly range in lakhs (LPA).
 * Handles "12-18 Lacs P.A.", "₹15L/yr - ₹25L/yr", "₹8,00,000/yr", "25,000 - 35,000 per month".
 */
export function parseSalaryLpa(text?: string): Range | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  if (/not disclosed|unpaid|\$|usd|€|£/.test(t)) return undefined;
  const monthly = /p\.?\s?m\.?(\s|$)|per month|\/mo|monthly|a month/.test(t);
  const tokens: { n: number; unit?: string }[] = [];
  const re = /(\d+(?:\.\d+)?)\s*(crore|cr|lakhs?|lacs?|lpa|l|k)?(?![a-z])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) && tokens.length < 2) tokens.push({ n: Number(m[1]), unit: m[2] });
  if (!tokens.length) return undefined;
  const lastUnit = [...tokens].reverse().find((x) => x.unit)?.unit;
  const toLakhs = ({ n, unit }: { n: number; unit?: string }) => {
    const u = unit ?? (n < 1000 ? lastUnit : undefined);
    let lakhs: number;
    if (u === 'crore' || u === 'cr') lakhs = n * 100;
    else if (u && /^(lakhs?|lacs?|lpa|l)$/.test(u)) lakhs = n;
    else if (u === 'k') lakhs = (n * 1000) / 100000;
    else lakhs = n / 100000;
    if (monthly) lakhs *= 12;
    return Math.round(lakhs * 10) / 10;
  };
  const values = tokens.map(toLakhs).filter((v) => v > 0);
  if (!values.length) return undefined;
  return { min: Math.min(...values), max: Math.max(...values) };
}

export function formatRange(r: Range, unit: string): string {
  if (r.max == null) return `${r.min}+ ${unit}`;
  if (r.max === r.min) return `${r.min} ${unit}`;
  return `${r.min}–${r.max} ${unit}`;
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayIso(): string {
  return isoDate(new Date());
}

export function addDaysIso(days: number, from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

export function daysSince(iso: string, now = Date.now()): number | undefined {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return undefined;
  return Math.max(0, Math.floor((now - t) / 86400000));
}

export function shortDate(ts: number | string): string {
  const d = typeof ts === 'number' ? new Date(ts) : new Date(`${ts}T00:00:00`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
