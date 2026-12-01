import { browser } from 'wxt/browser';
import type { Job, Profile } from './types';

export const EMPTY_PROFILE: Profile = {
  resumeText: '',
  preferredLocations: [],
  blockedCompanies: [],
};

type Jobs = Record<string, Job>;

export async function getJobs(): Promise<Jobs> {
  const r = await browser.storage.local.get('jobs');
  return (r.jobs as Jobs | undefined) ?? {};
}

async function setJobs(jobs: Jobs) {
  await browser.storage.local.set({ jobs });
}

export async function putJob(job: Job) {
  const jobs = await getJobs();
  jobs[job.id] = job;
  await setJobs(jobs);
}

/** Write several jobs in one go. */
export async function putJobs(list: Job[]) {
  if (!list.length) return;
  const jobs = await getJobs();
  for (const job of list) jobs[job.id] = job;
  await setJobs(jobs);
}

export async function patchJob(id: string, patch: Partial<Job>) {
  const jobs = await getJobs();
  if (!jobs[id]) return;
  jobs[id] = { ...jobs[id], ...patch, updatedAt: Date.now() };
  await setJobs(jobs);
}

export async function removeJob(id: string) {
  const jobs = await getJobs();
  delete jobs[id];
  await setJobs(jobs);
}

export async function getProfile(): Promise<Profile> {
  const r = await browser.storage.local.get('profile');
  return { ...EMPTY_PROFILE, ...((r.profile as Partial<Profile> | undefined) ?? {}) };
}

export async function putProfile(profile: Profile) {
  await browser.storage.local.set({ profile });
}

export function watch(key: 'jobs' | 'profile', cb: () => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && key in changes) cb();
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
