import { canonicalSkill, findSkills, skillRegex } from './skills';
import type { JobDetails } from './types';

export interface MatchResult {
  /** 0–100, or null when there's no resume or the job lists too few skills to judge. */
  score: number | null;
  matched: string[];
  missing: string[];
  jobSkills: string[];
}

/** Skills the job asks for: dictionary hits in the title + description, plus the site's own skill tags. */
export function jobSkills(job: Pick<JobDetails, 'title' | 'description' | 'keySkills'>): string[] {
  const out = new Map<string, string>();
  for (const s of findSkills(`${job.title}\n${job.description}`)) out.set(s.toLowerCase(), s);
  for (const tag of job.keySkills) {
    const name = canonicalSkill(tag) ?? tag.trim();
    if (name && name.length <= 40) out.set(name.toLowerCase(), out.get(name.toLowerCase()) ?? name);
  }
  return [...out.values()];
}

function resumeHas(skill: string, resumeSkills: Set<string>, resumeText: string): boolean {
  if (resumeSkills.has(skill.toLowerCase())) return true;
  // Skill tags outside the dictionary: look for the literal phrase.
  if (canonicalSkill(skill)) return false;
  const re = skillRegex(skill);
  return re.test(resumeText);
}

export function matchJob(
  job: Pick<JobDetails, 'title' | 'description' | 'keySkills'>,
  resumeText: string,
): MatchResult {
  const wanted = jobSkills(job);
  if (!resumeText.trim()) return { score: null, matched: [], missing: wanted, jobSkills: wanted };
  const resumeSkills = new Set(findSkills(resumeText).map((s) => s.toLowerCase()));
  const matched: string[] = [];
  const missing: string[] = [];
  for (const s of wanted) (resumeHas(s, resumeSkills, resumeText) ? matched : missing).push(s);
  const score = wanted.length >= 3 ? Math.round((matched.length / wanted.length) * 100) : null;
  return { score, matched, missing, jobSkills: wanted };
}
