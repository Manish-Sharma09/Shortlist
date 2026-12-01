import { oneLine, parseApplicants, parsePostedDays } from '../text';
import type { JobDetails } from '../types';
import { allTexts, first, firstText, sectionAfterHeading, textOf } from './dom';

/** Naukri job pages look like /job-listings-react-developer-acme-bengaluru-3-to-5-years-251124501234 */
export function naukriJobId(url: URL): string | null {
  if (!/(^|\.)naukri\.com$/.test(url.hostname)) return null;
  const m = url.pathname.match(/\/job-listings-.*?-(\d{8,})\/?$/);
  if (m?.[1]) return m[1];
  const param = url.searchParams.get('jobId');
  return url.pathname.includes('job-listings') && param ? param : null;
}

// Naukri uses CSS-module class names like "styles_jd-header-title__rZwM1"; match the stable part.
const TITLE = ['h1[class*="jd-header-title"]', '[class*="jd-header-title"]', 'header h1', 'h1'];
const COMPANY_LINK = ['[class*="jd-header-comp-name"] a', '[class*="comp-name"] a'];
const COMPANY_BOX = ['[class*="jd-header-comp-name"]', '[class*="comp-name"]'];
const EXPERIENCE = ['[class*="jhc__exp"]', '[class*="exp-wrap"]', '[class*="experience"]'];
const SALARY = ['[class*="jhc__salary"]', '[class*="salary-wrap"]', '[class*="salary"]'];
const LOCATION = ['[class*="jhc__location"]', '[class*="loc-wrap"]', '[class*="location"]'];
const DESCRIPTION = [
  '[class*="job-desc-container"]',
  '[class*="dang-inner-html"]',
  'section[class*="job-desc"]',
  '[class*="JDC"]',
];

export function extractNaukri(doc: Document): Partial<JobDetails> {
  const title = firstText(doc, TITLE);

  let company = firstText(doc, COMPANY_LINK);
  if (!company) {
    // The company box also holds the rating ("3.9") and review count; keep only the name.
    company = firstText(doc, COMPANY_BOX)
      .replace(/\d(\.\d)?\s*[\d,.k]*\s*reviews?.*/i, '')
      .trim();
  }

  const stats = allTexts(doc, '[class*="jhc__stat"]');
  const postedText = stats.find((s) => /posted/i.test(s));
  const applicantsText = stats.find((s) => /applicant/i.test(s));

  const description =
    textOf(first(doc, DESCRIPTION)) || sectionAfterHeading(doc, /^job description$/i);

  const keySkills = [
    ...new Set(
      allTexts(doc, '[class*="key-skill"] a, [class*="key-skill"] [class*="chip"]').filter(
        (s) => s.length > 1 && s.length <= 40 && !/key ?skills|preferred/i.test(s),
      ),
    ),
  ];

  return {
    title,
    company,
    experience: firstText(doc, EXPERIENCE) || undefined,
    salary: firstText(doc, SALARY) || undefined,
    location: oneLine(firstText(doc, LOCATION)) || undefined,
    postedText,
    postedDaysAgo: parsePostedDays(postedText),
    applicantsText,
    applicants: parseApplicants(applicantsText),
    description,
    keySkills,
  };
}
