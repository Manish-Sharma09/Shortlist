import { APPLIED_LABEL, normalizeTitle, oneLine, parsePostedDays } from '../text';
import type { AppliedListing } from '../types';
import { textOf } from './dom';

/** LinkedIn's list of jobs you applied to (My jobs → Applied). */
export const LINKEDIN_APPLIED_URL = 'https://www.linkedin.com/my-items/saved-jobs/?cardType=APPLIED';

/** LinkedIn's "My jobs" pages, where the Applied list lives. */
export function isLinkedInMyJobs(href: string): boolean {
  try {
    const url = new URL(href);
    return /(^|\.)linkedin\.com$/.test(url.hostname) && /^\/(my-items\/|jobs-tracker)/.test(url.pathname);
  } catch {
    return false;
  }
}

const JOB_LINK = /\/jobs\/view\/(?:[^/?#]*?-)?(\d{6,})/;
const LINKS = 'a[href*="/jobs/view/"]';

function linkId(a: Element): string | null {
  return a.getAttribute('href')?.match(JOB_LINK)?.[1] ?? null;
}

function jobIdsIn(el: Element): Set<string> {
  const ids = new Set<string>();
  for (const a of el.querySelectorAll(LINKS)) {
    const id = linkId(a);
    if (id) ids.add(id);
  }
  return ids;
}

/** The biggest element around a job link that holds no other job: that job's card in the list. */
function cardFor(link: Element, stop: Element): Element {
  let card = link;
  for (let up = link.parentElement, i = 0; up && up !== stop && i < 10; up = up.parentElement, i++) {
    if (jobIdsIn(up).size > 1) break;
    card = up;
  }
  return card;
}

/** First piece of visible text inside, so a hidden screen-reader copy of the title is skipped. */
function firstTextIn(el: Element): string {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = oneLine(n.nodeValue);
    if (t) return t;
  }
  return '';
}

const VERIFIED = /\s*,?\s*(?:with verification|verified)$/i;

// Lines on a card that are status, insights or buttons, never the company or location.
const NOT_COMPANY =
  /\bago\b|^applied$|^application (?:viewed|submitted|status|sent)|^resume (?:downloaded|viewed)|^no longer|^actively|^easy apply|^promoted|^reposted|^be an early|connections?\b|alumni|^verified|with verification|^(?:saved?|unsave|more|message|status)$|^\d+\s*(?:applicants?|people)/i;

const isAppliedLine = (l: string) => /^applied$/i.test(l) || APPLIED_LABEL.test(l);
const LOOKS_LIKE_PLACE = /,|india|remote|hybrid|on-site|onsite|area|\(/i;

/**
 * Applied jobs listed on the page: each job card that says "Applied". Reads what's on screen
 * only; paging through the list is up to the person.
 */
export function readAppliedList(doc: Document): AppliedListing[] {
  const root = doc.body ?? doc.documentElement;
  const seen = new Set<string>();
  const found: AppliedListing[] = [];

  for (const link of root.querySelectorAll(LINKS)) {
    const id = linkId(link);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const card = cardFor(link, root);
    const text = textOf(card);
    if (text.length > 1500) continue; // not a list card
    const lines = text
      .split(/\n|\s+·\s+/)
      .map((l) => oneLine(l))
      .filter(Boolean);
    const at = lines.findIndex(isAppliedLine);
    if (at < 0) continue;
    // "Applied" and "3d ago" can sit on separate lines.
    const next = lines[at + 1] ?? '';
    const appliedText = /^applied$/i.test(lines[at] ?? '') && /\bago\b/i.test(next) ? next : (lines[at] ?? '');

    const titleLinks = [...card.querySelectorAll(LINKS)].filter((a) => linkId(a) === id);
    const title = (titleLinks.map(firstTextIn).find(Boolean) ?? '').replace(VERIFIED, '');
    if (!title) continue;
    const titleKey = normalizeTitle(title);

    const rest = lines.filter(
      (l) => !normalizeTitle(l).includes(titleKey) && !isAppliedLine(l) && !NOT_COMPANY.test(l),
    );
    const company = rest[0] ?? '';
    const location = rest.slice(1).find((l) => LOOKS_LIKE_PLACE.test(l));

    found.push({ sourceId: id, title, company, location, daysAgo: parsePostedDays(appliedText) });
  }
  return found;
}
