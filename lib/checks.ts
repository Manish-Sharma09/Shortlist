import {
  formatRange,
  normalizeCompany,
  parseExperience,
  parseSalaryLpa,
} from './text';
import type { Flag, JobDetails, Level, Profile } from './types';

const SCAM =
  /(registration fee|security deposit|refundable deposit|processing fee|training fee|joining fee|pay (a |the |an )?(fee|deposit|amount)|whatsapp only|100% job guarantee|job guarantee|guaranteed (job|placement|income)|earn (rs\.?|₹|inr)?\s?[\d,]+\+? ?(per|\/|a) ?(day|week))/i;

const CLIENT_PHRASE =
  /\b(for (one of )?our (esteemed |reputed |leading |prestigious )?clients?|on behalf of (our|a|one of our) clients?|our client is|client of ours|hiring for (a|one of the|one of our) (leading|reputed|top|esteemed|prestigious))\b/i;

const AGENCY_NAME =
  /\b(consultan(ts|cy)|consulting|placements?|staffing|manpower|recruit(ment|ers|ing)|hr (solutions|services|consultants?)|talent (solutions|hunt|bridge)|search partners|job (hub|point|zone))\b/i;

const KNOWN_EMPLOYERS =
  /\b(tata consultancy|tcs|boston consulting|bcg|deloitte|kpmg|accenture|capgemini|mckinsey|bain|ernst|ey|pwc|pricewaterhouse|cognizant|infosys|wipro|hcl|tech mahindra|ibm|genpact|zs associates)\b/i;

/** Signs the listing is stale, fake, an agency post, or a scam. */
export function redFlags(job: JobDetails, profile: Profile): Flag[] {
  const flags: Flag[] = [];
  const text = `${job.title}\n${job.description}`;

  const blocked = profile.blockedCompanies.find(
    (c) => c.trim() && normalizeCompany(job.company).includes(normalizeCompany(c)),
  );
  if (blocked) flags.push({ level: 'high', text: `${job.company} is on your list of companies to skip.` });

  if (SCAM.test(text)) {
    flags.push({
      level: 'high',
      text: 'Mentions fees, deposits or guaranteed income. Real employers never ask you to pay.',
    });
  }

  if (job.validThrough) {
    const end = Date.parse(job.validThrough);
    if (!Number.isNaN(end) && end < Date.now()) {
      flags.push({ level: 'high', text: 'This listing has passed its closing date.' });
    }
  }

  const days = job.postedDaysAgo;
  if (days != null && days >= 30) {
    flags.push({ level: 'high', text: `Posted ${days}+ days ago. It may already be filled.` });
  } else if (days != null && days >= 14) {
    flags.push({ level: 'medium', text: `Posted ${days} days ago. Apply soon or skip.` });
  }

  if (job.reposted) {
    flags.push({ level: 'medium', text: 'Reposted, so this role may have been open for a long time.' });
  }

  if (CLIENT_PHRASE.test(text)) {
    flags.push({ level: 'medium', text: 'Posted by a recruiter for an unnamed client company.' });
  } else if (AGENCY_NAME.test(job.company) && !KNOWN_EMPLOYERS.test(job.company)) {
    flags.push({ level: 'low', text: 'The company name suggests a recruitment agency.' });
  }

  const n = job.applicants;
  if (n != null && n >= 1000) {
    flags.push({ level: 'medium', text: `${n.toLocaleString('en-IN')}+ people have already applied.` });
  } else if (n != null && n >= 100) {
    flags.push({ level: 'low', text: `${n.toLocaleString('en-IN')}+ people have already applied.` });
  }

  if (job.description && job.description.length < 400) {
    flags.push({ level: 'low', text: 'Very short description. Ask for details before you apply.' });
  }

  return flags;
}

/** How well the role fits your experience, salary and city preferences. */
export function fitNotes(job: JobDetails, profile: Profile): Flag[] {
  const notes: Flag[] = [];

  const exp = parseExperience(job.experience) ?? parseExperience(job.description);
  const y = profile.yearsExperience;
  if (exp && y != null) {
    if (y < exp.min) {
      notes.push({
        level: exp.min - y >= 2 ? 'medium' : 'low',
        text: `Asks for ${formatRange(exp, 'years')}. You have ${y}.`,
      });
    } else if (exp.max != null && y > exp.max + 2) {
      notes.push({ level: 'low', text: `Asks for up to ${exp.max} years. You may be overqualified.` });
    }
  }

  const pay = parseSalaryLpa(job.salary);
  const want = profile.minSalaryLpa;
  if (pay?.max != null && want && pay.max < want) {
    notes.push({
      level: 'medium',
      text: `Pays up to ${pay.max} LPA, below your minimum of ${want} LPA.`,
    });
  }

  const prefs = profile.preferredLocations.map((l) => l.trim().toLowerCase()).filter(Boolean);
  const loc = (job.location ?? '').toLowerCase();
  if (prefs.length && loc && !/remote|work from home|anywhere/.test(loc)) {
    if (!prefs.some((p) => loc.includes(p))) {
      notes.push({ level: 'low', text: `Based in ${job.location}, outside your preferred cities.` });
    }
  }

  return notes;
}

const RANK: Record<Level, number> = { low: 1, medium: 2, high: 3 };

export function worstLevel(flags: Flag[]): Level | null {
  let worst: Level | null = null;
  for (const f of flags) if (!worst || RANK[f.level] > RANK[worst]) worst = f.level;
  return worst;
}

export function sortFlags(flags: Flag[]): Flag[] {
  return [...flags].sort((a, b) => RANK[b.level] - RANK[a.level]);
}
