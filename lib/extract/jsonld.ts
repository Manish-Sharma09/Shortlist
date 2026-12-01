import { daysSince, htmlToText, oneLine } from '../text';
import type { JobDetails } from '../types';

type Json = Record<string, unknown>;

function* walk(node: unknown): Generator<Json> {
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n);
  } else if (node && typeof node === 'object') {
    const obj = node as Json;
    yield obj;
    if (obj['@graph']) yield* walk(obj['@graph']);
  }
}

function isJobPosting(o: Json): boolean {
  const t = o['@type'];
  return t === 'JobPosting' || (Array.isArray(t) && t.includes('JobPosting'));
}

function str(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (v && typeof v === 'object' && 'name' in v) return str((v as Json).name);
  return undefined;
}

function locationOf(v: unknown): string | undefined {
  const list = Array.isArray(v) ? v : v ? [v] : [];
  const places = list
    .map((loc) => {
      const addr = (loc as Json)?.address as Json | undefined;
      if (!addr) return str(loc);
      return str(addr.addressLocality) ?? str(addr.addressRegion) ?? str(addr.addressCountry);
    })
    .filter((s): s is string => !!s);
  return places.length ? [...new Set(places)].join(', ') : undefined;
}

function salaryOf(v: unknown): string | undefined {
  if (!v || typeof v !== 'object') return str(v);
  const s = v as Json;
  const value = s.value as Json | number | undefined;
  const currency = str(s.currency) ?? 'INR';
  if (currency !== 'INR') return undefined;
  const unit = String((typeof value === 'object' && value?.unitText) || 'YEAR').toUpperCase();
  const min = typeof value === 'object' ? Number(value?.minValue ?? value?.value) : Number(value);
  const max = typeof value === 'object' ? Number(value?.maxValue ?? value?.value) : Number(value);
  if (!min && !max) return undefined;
  const fmt = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  const per = unit === 'MONTH' ? ' per month' : ' per year';
  return min && max && min !== max ? `${fmt(min)} - ${fmt(max)}${per}` : `${fmt(min || max)}${per}`;
}

function experienceOf(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') {
    const months = Number((v as Json).monthsOfExperience);
    if (months) return `${Math.round(months / 12)}+ years`;
  }
  return undefined;
}

/** schema.org JobPosting data that job sites publish for Google Jobs. */
export function readJsonLd(doc: Document): Partial<JobDetails> | null {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try {
      data = JSON.parse(script.textContent ?? '');
    } catch {
      continue;
    }
    for (const obj of walk(data)) {
      if (!isJobPosting(obj)) continue;
      const datePosted = str(obj.datePosted);
      const skills = obj.skills;
      return {
        title: oneLine(str(obj.title)),
        company: oneLine(str(obj.hiringOrganization)),
        location: locationOf(obj.jobLocation),
        salary: salaryOf(obj.baseSalary),
        experience: experienceOf(obj.experienceRequirements),
        description: htmlToText(str(obj.description) ?? ''),
        postedDaysAgo: datePosted ? daysSince(datePosted) : undefined,
        validThrough: str(obj.validThrough),
        keySkills:
          typeof skills === 'string'
            ? skills.split(/,|\|/).map((s) => s.trim()).filter(Boolean)
            : [],
      };
    }
  }
  return null;
}
