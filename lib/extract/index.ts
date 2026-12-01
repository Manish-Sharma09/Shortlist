import { normalizeTitle } from '../text';
import type { JobDetails, Source } from '../types';
import { readJsonLd } from './jsonld';
import { extractLinkedIn, linkedInApplied, linkedInJobId } from './linkedin';

export { isLinkedInMyJobs, LINKEDIN_APPLIED_URL, readAppliedList } from './linkedin-applied';
import { extractNaukri, naukriJobId } from './naukri';

export interface JobPageRef {
  source: Source;
  sourceId: string;
  url: string;
}

/** Is this URL a single job we can read? Returns the canonical job link if so. */
export function detectJobPage(href: string): JobPageRef | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const li = linkedInJobId(url);
  if (li) return { source: 'linkedin', sourceId: li, url: `https://www.linkedin.com/jobs/view/${li}/` };
  const nk = naukriJobId(url);
  if (nk) return { source: 'naukri', sourceId: nk, url: `${url.origin}${url.pathname}` };
  return null;
}

export interface AppliedState {
  /** Title of the job the label was found next to. */
  title: string;
  /** From "Applied 3 days ago"; undefined when the site gives no time. */
  daysAgo?: number;
}

/** Does the site show the job on screen as already applied to? LinkedIn only for now. */
export function readApplied(doc: Document, href: string): AppliedState | null {
  return detectJobPage(href)?.source === 'linkedin' ? linkedInApplied(doc) : null;
}

function pick<T>(primary: T | undefined, fallback: T | undefined): T | undefined {
  if (primary == null || primary === '' || (Array.isArray(primary) && !primary.length)) return fallback;
  return primary;
}

/**
 * Read the job on the current page. Page elements come first because both sites are
 * single-page apps and their JSON-LD can belong to the first job loaded, not the one on screen.
 * JSON-LD only fills gaps, and only when its title agrees with the page.
 */
export function extractJob(doc: Document, href: string): JobDetails | null {
  const ref = detectJobPage(href);
  if (!ref) return null;
  const dom = ref.source === 'linkedin' ? extractLinkedIn(doc) : extractNaukri(doc);
  const ld = readJsonLd(doc);
  const ldAgrees =
    !!ld?.title && (!dom.title || normalizeTitle(ld.title) === normalizeTitle(dom.title));
  const fill = ldAgrees ? ld : null;

  const title = pick(dom.title, fill?.title) ?? '';
  if (!title) return null;

  return {
    ...ref,
    title,
    company: pick(dom.company, fill?.company) ?? '',
    location: pick(dom.location, fill?.location),
    experience: pick(dom.experience, fill?.experience),
    salary: pick(dom.salary, fill?.salary),
    postedText: dom.postedText,
    postedDaysAgo: pick(dom.postedDaysAgo, fill?.postedDaysAgo),
    reposted: dom.reposted,
    applicants: dom.applicants,
    applicantsText: dom.applicantsText,
    validThrough: fill?.validThrough,
    keySkills: pick(dom.keySkills, fill?.keySkills) ?? [],
    description: pick(dom.description, fill?.description) ?? '',
  };
}
