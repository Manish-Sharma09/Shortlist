import { addDaysIso, dupKey, todayIso } from './text';
import {
  SOURCE_LABEL,
  STATUSES,
  type AppliedListing,
  type Job,
  type JobDetails,
  type Level,
  type Status,
} from './types';

export function jobIdOf(d: Pick<JobDetails, 'source' | 'sourceId'>): string {
  return `${d.source}:${d.sourceId}`;
}

export function createJob(
  d: JobDetails,
  extras: { match: number | null; risk: Level | null; flagCount: number },
): Job {
  const now = Date.now();
  return {
    ...d,
    id: jobIdOf(d),
    status: 'saved',
    savedAt: now,
    updatedAt: now,
    notes: '',
    ...extras,
  };
}

/** Moving to "Applied" stamps the date and sets a follow-up one week after it. */
export function statusPatch(job: Job, status: Status, appliedAt = Date.now()): Partial<Job> {
  const patch: Partial<Job> = { status };
  if (status === 'applied' && !job.appliedAt) {
    patch.appliedAt = appliedAt;
    if (!job.followUpOn) patch.followUpOn = addDaysIso(7, new Date(appliedAt));
  }
  if (status === 'offer' || status === 'rejected') patch.followUpOn = undefined;
  return patch;
}

/**
 * The site shows this job as applied: move it from Saved to Applied, dated when the site says.
 * Never moves a job backwards, and a job someone moved back to Saved by hand (it still has
 * an applied date) stays where they put it.
 */
export function appliedOnSitePatch(job: Job, appliedAt: number): Partial<Job> | null {
  if (job.status !== 'saved' || job.appliedAt) return null;
  return statusPatch(job, 'applied', appliedAt);
}

const DAY_MS = 86_400_000;

export interface ImportPlan {
  /** Jobs to write, complete. */
  writes: Job[];
  /** New to the tracker. */
  added: number;
  /** Already saved, moving to Applied. */
  updated: number;
  /** Already Applied or further along, or moved back to Saved by hand. */
  already: number;
}

/**
 * What importing LinkedIn's Applied list would change. Same rules as marking a single job:
 * a role saved from the other site is updated rather than added twice, nothing moves backwards.
 */
export function planImport(jobs: Record<string, Job>, listings: AppliedListing[], now = Date.now()): ImportPlan {
  const plan: ImportPlan = { writes: [], added: 0, updated: 0, already: 0 };
  const next = { ...jobs };
  for (const l of listings) {
    const details: JobDetails = {
      source: 'linkedin',
      sourceId: l.sourceId,
      url: `https://www.linkedin.com/jobs/view/${l.sourceId}/`,
      title: l.title,
      company: l.company,
      location: l.location,
      keySkills: [],
      description: '',
    };
    const appliedAt = now - (l.daysAgo ?? 0) * DAY_MS;
    const target = next[jobIdOf(details)] ?? findTwin(next, details);
    let job: Job;
    if (target) {
      const patch = appliedOnSitePatch(target, appliedAt);
      if (!patch) {
        plan.already++;
        continue;
      }
      job = { ...target, ...patch, updatedAt: now };
      plan.updated++;
    } else {
      const fresh = createJob(details, { match: null, risk: null, flagCount: 0 });
      job = { ...fresh, ...statusPatch(fresh, 'applied', appliedAt) };
      plan.added++;
    }
    next[job.id] = job;
    plan.writes.push(job);
  }
  return plan;
}

export function isFollowUpDue(job: Job, today = todayIso()): boolean {
  return (
    !!job.followUpOn &&
    job.followUpOn <= today &&
    (job.status === 'applied' || job.status === 'interview')
  );
}

/** Another saved job for the same role at the same company (e.g. found on the other site). */
export function findTwin(jobs: Record<string, Job>, d: JobDetails): Job | undefined {
  const id = jobIdOf(d);
  const key = dupKey(d.company, d.title);
  return Object.values(jobs).find((j) => j.id !== id && dupKey(j.company, j.title) === key);
}

export function statusLabel(s: Status): string {
  return STATUSES.find((x) => x.id === s)?.label ?? s;
}

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(jobs: Job[]): string {
  const header = [
    'Title', 'Company', 'Location', 'Source', 'Status', 'Match %', 'Red flags',
    'Salary', 'Experience', 'Saved on', 'Applied on', 'Follow up on', 'URL', 'Notes',
  ];
  const day = (ts?: number) => (ts ? new Date(ts).toISOString().slice(0, 10) : '');
  const rows = jobs.map((j) => [
    j.title, j.company, j.location, SOURCE_LABEL[j.source], statusLabel(j.status),
    j.match ?? '', j.flagCount ?? 0, j.salary, j.experience, day(j.savedAt),
    day(j.appliedAt), j.followUpOn, j.url, j.notes,
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
}
