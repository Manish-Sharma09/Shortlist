import { APPLIED_LABEL, normalizeTitle, oneLine, parseApplicants, parsePostedDays } from '../text';
import type { JobDetails } from '../types';
import {
  closestUp,
  commonAncestor,
  elementsWithText,
  first,
  firstText,
  nearest,
  sectionAfterHeading,
  textOf,
} from './dom';

/**
 * LinkedIn names the browser tab "(3) Frontend Engineer | Acme | LinkedIn" on job pages.
 * That survives redesigns that scramble every class name, so it anchors the title and company.
 */
export function fromDocTitle(docTitle: string): { title: string; company: string } | null {
  const parts = oneLine(docTitle)
    .replace(/^\(\d+\+?\)\s*/, '')
    .split(/\s+\|\s+/)
    .map((s) => s.trim());
  if (parts.length < 3 || !/^linkedin$/i.test(parts[parts.length - 1] ?? '')) return null;
  const company = parts[parts.length - 2] ?? '';
  const title = parts.slice(0, -2).join(' | ');
  return title && company ? { title, company } : null;
}

/** Job id from /jobs/view/123/ or any /jobs/... page with ?currentJobId=123. */
export function linkedInJobId(url: URL): string | null {
  if (!/(^|\.)linkedin\.com$/.test(url.hostname) || !url.pathname.startsWith('/jobs')) return null;
  const view = url.pathname.match(/\/jobs\/view\/(?:[^/]*?-)?(\d{6,})/);
  if (view?.[1]) return view[1];
  const current = url.searchParams.get('currentJobId');
  return current && /^\d+$/.test(current) ? current : null;
}

// LinkedIn renames classes often. Each list goes from the current layout to older ones.
const TITLE = [
  '.job-details-jobs-unified-top-card__job-title h1',
  '.job-details-jobs-unified-top-card__job-title',
  '.jobs-unified-top-card__job-title',
  '.top-card-layout__title',
];

// Broad enough to catch the wrong heading on a redesigned page, so only used after the tab title.
const TITLE_LOOSE = ['.jobs-search__job-details h1', '.jobs-details h1', 'main h1'];

const COMPANY = [
  '.job-details-jobs-unified-top-card__company-name a',
  '.job-details-jobs-unified-top-card__company-name',
  '.jobs-unified-top-card__company-name a',
  '.jobs-unified-top-card__company-name',
  '.topcard__org-name-link',
  '.top-card-layout__card .topcard__flavor a',
];

const META = [
  '.job-details-jobs-unified-top-card__primary-description-container',
  '.job-details-jobs-unified-top-card__tertiary-description-container',
  '.job-details-jobs-unified-top-card__primary-description',
  '.jobs-unified-top-card__primary-description',
  '.topcard__flavor-row',
];

const DESCRIPTION = [
  '#job-details',
  '.jobs-description__content .jobs-box__html-content',
  '.jobs-description-content__text',
  '.jobs-description__content',
  '.show-more-less-html__markup',
  '.description__text',
];

const SALARY = /₹\s?[\d.,]+\s*(?:l|k|cr|lakh)?(?:\/(?:yr|mo|month|year))?(?:\s*[-–]\s*₹\s?[\d.,]+\s*(?:l|k|cr|lakh)?(?:\/(?:yr|mo|month|year))?)?/i;

const ABOUT = /^about the job$/i;

/** Where the job on screen is: its title element, the "About the job" heading, and the tab title. */
function findTitle(doc: Document) {
  const root = doc.body ?? doc;
  const tab = fromDocTitle(doc.title);
  const about = elementsWithText(root, (t) => ABOUT.test(t), 1)[0] ?? null;
  let el = first(doc, TITLE);
  if (!el && tab) {
    const want = normalizeTitle(tab.title);
    const hits = elementsWithText(root, (t) => t.length <= tab.title.length + 20 && normalizeTitle(t) === want, 10);
    el = nearest(hits, about) ?? null;
  }
  el ??= first(doc, TITLE_LOOSE);
  const title = oneLine(textOf(el)) || tab?.title || '';
  return { el, title, tab, about };
}

/** The top card: everything around the title (company, location, posted, applicants, salary pill). */
function topCard(titleEl: Element | null, title: string): Element | null {
  return closestUp(titleEl, 7, (e) => textOf(e).length > title.length + 60) ?? titleEl?.parentElement ?? null;
}

// Bare "Applied" also labels jobs in the search list, so on its own it only counts inside
// this job's top card or on a button. With a time (APPLIED_LABEL) it counts anywhere in the pane.
const APPLIED_DONE = /^(?:see application|application submitted)$/i;

/**
 * Does LinkedIn show the job on screen as applied? Reads only that job's details pane, never
 * the job list beside it. Returns the title it checked so callers can make sure the page
 * hasn't moved on to another job.
 */
export function linkedInApplied(doc: Document): { title: string; daysAgo?: number } | null {
  const { el, title, about } = findTitle(doc);
  if (!el || !title) return null;
  const card = topCard(el, title);
  const pane = (about && commonAncestor(el, about)) || card;
  if (!pane) return null;

  const hits = elementsWithText(pane, (t) => /^applied\b/i.test(t) || APPLIED_DONE.test(t), 20);
  for (const hit of hits) {
    const own = oneLine(hit.textContent);
    // The time can sit in its own element: <span>Applied</span> <time>3 days ago</time>.
    let withNext = own;
    for (let n = hit.nextSibling, i = 0; n && i < 3; n = n.nextSibling, i++) withNext += ` ${n.textContent ?? ''}`;
    for (const text of [own, oneLine(withNext), oneLine(hit.parentElement?.textContent)]) {
      const m = text.length <= 80 ? text.match(APPLIED_LABEL) : null;
      if (m) return { title, daysAgo: parsePostedDays(m[0]) };
    }
    if (APPLIED_DONE.test(own)) return { title };
    if (/^applied$/i.test(own) && (card?.contains(hit) || hit.closest('button, [role="button"]'))) return { title };
  }
  return null;
}

export function extractLinkedIn(doc: Document): Partial<JobDetails> {
  const { el: titleEl, title, tab } = findTitle(doc);
  const tabMatches = !!tab && normalizeTitle(tab.title) === normalizeTitle(title);

  const card = topCard(titleEl, title);
  const cardText = textOf(card);

  let company = firstText(doc, COMPANY);
  if (!company && tabMatches) company = tab.company;
  if (!company && card) {
    const links = card.querySelectorAll('a[href*="/company/"]');
    company = [...links].map((a) => oneLine(a.textContent)).find(Boolean) ?? '';
  }

  const meta = firstText(doc, META) || cardText;
  const parts = meta
    .split(/\s+·\s+|\n/)
    .map((s) => s.trim())
    .filter((s) => s && s.length < 100)
    .slice(0, 15);
  const location = parts.find(
    (p) => p !== title && p !== company && !/ago|applicant|clicked|promoted|response|apply/i.test(p) && /,|india|remote|hybrid|on-site/i.test(p),
  );
  const postedText = parts.find((p) => /ago|just now|today/i.test(p) && !/^applied\b/i.test(p));
  const applicantsText = parts.find((p) => /applicant|clicked apply/i.test(p));

  const description = textOf(first(doc, DESCRIPTION)) || sectionAfterHeading(doc, ABOUT);
  const salary = cardText.match(SALARY)?.[0];

  return {
    title,
    company,
    location,
    postedText,
    postedDaysAgo: parsePostedDays(postedText ?? meta),
    reposted: /reposted/i.test(meta),
    applicantsText,
    applicants: parseApplicants(applicantsText ?? meta),
    salary,
    description,
    keySkills: [],
  };
}
