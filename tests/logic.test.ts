import { describe, expect, it } from 'vitest';
import { fitNotes, redFlags } from '../lib/checks';
import { appliedOnSitePatch, jobIdOf, planImport, statusPatch, toCsv, createJob } from '../lib/jobs';
import { matchJob } from '../lib/match';
import { findSkills } from '../lib/skills';
import {
  dupKey,
  htmlToText,
  parseApplicants,
  parseExperience,
  APPLIED_LABEL,
  parsePostedDays,
  parseSalaryLpa,
} from '../lib/text';
import type { JobDetails, Profile } from '../lib/types';

const profile: Profile = { resumeText: '', preferredLocations: [], blockedCompanies: [] };

const job = (over: Partial<JobDetails> = {}): JobDetails => ({
  source: 'naukri',
  sourceId: '123456789012',
  url: 'https://www.naukri.com/job-listings-x-123456789012',
  title: 'React Developer',
  company: 'Acme Software Pvt Ltd',
  keySkills: [],
  description: 'We need a React and TypeScript developer. '.repeat(20),
  ...over,
});

describe('skills', () => {
  it('respects word edges and prefers longer names', () => {
    expect(findSkills('Java and JavaScript')).toEqual(expect.arrayContaining(['Java', 'JavaScript']));
    expect(findSkills('JavaScript only')).not.toContain('Java');
    expect(findSkills('React Native apps')).toEqual(['React Native']);
    expect(findSkills('C++, C# and .NET Core')).toEqual(expect.arrayContaining(['C++', 'C#', '.NET']));
    expect(findSkills('Node.js / ReactJS / MySQL')).toEqual(expect.arrayContaining(['Node.js', 'React', 'MySQL']));
    expect(findSkills('mysql')).not.toContain('SQL');
  });

  it('treats plain-English words as skills only when capitalised like the tool', () => {
    expect(findSkills('You will excel in a fast team')).not.toContain('Excel');
    expect(findSkills('Advanced Excel and VBA')).toContain('Excel');
    expect(findSkills('and the rest of the team')).not.toContain('REST API');
    expect(findSkills('Build REST services')).toContain('REST API');
  });
});

describe('match', () => {
  it('scores skills from the job against the resume', () => {
    const m = matchJob(
      { title: 'Reporting Analyst', description: 'SQL, Power BI, Python and Advanced Excel needed', keySkills: ['Tableau'] },
      'Worked with SQL and PowerBI dashboards, MS Excel',
    );
    expect(m.matched.sort()).toEqual(['Excel', 'Power BI', 'SQL']);
    expect(m.missing.sort()).toEqual(['Python', 'Tableau']);
    expect(m.score).toBe(60);
  });

  it('gives no score without a resume or with too few skills', () => {
    expect(matchJob({ title: 'x', description: 'SQL Python Java', keySkills: [] }, '').score).toBeNull();
    expect(matchJob({ title: 'x', description: 'SQL only', keySkills: [] }, 'SQL').score).toBeNull();
  });

  it('matches site skill tags that are not in the dictionary', () => {
    const m = matchJob({ title: 'x', description: 'SQL Python Java', keySkills: ['Zoho Books'] }, 'Zoho Books, SQL');
    expect(m.matched).toContain('Zoho Books');
  });
});

describe('text parsing', () => {
  it('reads posted dates', () => {
    expect(parsePostedDays('Posted: 30+ Days Ago')).toBe(30);
    expect(parsePostedDays('Reposted 2 weeks ago')).toBe(14);
    expect(parsePostedDays('Posted: Just now')).toBe(0);
    expect(parsePostedDays('1 month ago')).toBe(30);
    expect(parsePostedDays('an hour ago')).toBe(0);
  });

  it('reads the short forms on LinkedIn\'s applied list', () => {
    expect(parsePostedDays('Applied 3d ago')).toBe(3);
    expect(parsePostedDays('Applied 2w ago')).toBe(14);
    expect(parsePostedDays('Applied 1mo ago')).toBe(30);
    expect(parsePostedDays('Applied 1yr ago')).toBe(365);
    expect(parsePostedDays('Applied 5m ago')).toBe(0);
    expect(parsePostedDays('Applied 4h ago')).toBe(0);
    expect(APPLIED_LABEL.test('Applied 3d ago')).toBe(true);
    expect(APPLIED_LABEL.test('Applied 3 days ago')).toBe(true);
    expect(APPLIED_LABEL.test('Applied Scientist')).toBe(false);
    expect(APPLIED_LABEL.test('Applied AI Engineer')).toBe(false);
  });

  it('reads applicant counts', () => {
    expect(parseApplicants('Over 100 applicants')).toBe(100);
    expect(parseApplicants('Applicants: 500+')).toBe(500);
    expect(parseApplicants('1,234 applicants')).toBe(1234);
    expect(parseApplicants('Over 100 people clicked apply')).toBe(100);
  });

  it('reads experience ranges', () => {
    expect(parseExperience('3-5 Yrs')).toEqual({ min: 3, max: 5 });
    expect(parseExperience('3 to 5 years')).toEqual({ min: 3, max: 5 });
    expect(parseExperience('5+ years of experience')).toEqual({ min: 5 });
    expect(parseExperience('Minimum 2 years in sales')).toEqual({ min: 2 });
    expect(parseExperience('4 years of hands-on experience')).toEqual({ min: 4 });
    expect(parseExperience('Freshers welcome')).toEqual({ min: 0, max: 1 });
  });

  it('reads Indian salary formats as LPA', () => {
    expect(parseSalaryLpa('12-18 Lacs P.A.')).toEqual({ min: 12, max: 18 });
    expect(parseSalaryLpa('₹15L/yr - ₹25L/yr')).toEqual({ min: 15, max: 25 });
    expect(parseSalaryLpa('₹8,00,000/yr - ₹12,00,000/yr')).toEqual({ min: 8, max: 12 });
    expect(parseSalaryLpa('25,000 - 35,000 per month')).toEqual({ min: 3, max: 4.2 });
    expect(parseSalaryLpa('Not disclosed')).toBeUndefined();
    expect(parseSalaryLpa('$100K/yr')).toBeUndefined();
  });

  it('decodes HTML descriptions', () => {
    expect(htmlToText('<p>Hello&nbsp;<b>world</b></p><ul><li>One</li><li>Two &amp; three</li></ul>')).toBe(
      'Hello world\n• One\n• Two & three',
    );
  });

  it('links the same role across sites', () => {
    expect(dupKey('Acme Software Pvt. Ltd.', 'React Developer')).toBe(dupKey('ACME Software', 'React developer'));
  });
});

describe('red flags', () => {
  it('flags scams, stale posts and agency posts', () => {
    const flags = redFlags(
      job({
        postedDaysAgo: 45,
        description: 'Hiring for one of our esteemed clients. Pay a refundable deposit of Rs 2000. '.repeat(8),
      }),
      profile,
    );
    const text = flags.map((f) => f.text).join(' ');
    expect(text).toMatch(/fees, deposits/);
    expect(text).toMatch(/45\+ days ago/);
    expect(text).toMatch(/unnamed client/);
  });

  it('does not call big IT employers agencies', () => {
    expect(redFlags(job({ company: 'Tata Consultancy Services' }), profile)).toEqual([]);
    expect(redFlags(job({ company: 'Quick Staffing Solutions' }), profile)[0]?.text).toMatch(/agency/);
  });

  it('honours the skip list', () => {
    const f = redFlags(job(), { ...profile, blockedCompanies: ['acme software'] });
    expect(f[0]?.level).toBe('high');
  });

  it('notes experience, salary and city mismatches', () => {
    const notes = fitNotes(job({ experience: '5-8 Yrs', salary: '6-9 Lacs P.A.', location: 'Chennai' }), {
      ...profile,
      yearsExperience: 2,
      minSalaryLpa: 12,
      preferredLocations: ['Bengaluru', 'Pune'],
    });
    expect(notes.map((n) => n.text)).toEqual([
      'Asks for 5–8 years. You have 2.',
      'Pays up to 9 LPA, below your minimum of 12 LPA.',
      'Based in Chennai, outside your preferred cities.',
    ]);
  });
});

describe('jobs', () => {
  it('sets a follow-up a week after applying', () => {
    const j = createJob(job(), { match: 70, risk: null, flagCount: 0 });
    expect(j.id).toBe(jobIdOf(j));
    const p = statusPatch(j, 'applied');
    expect(p.appliedAt).toBeTypeOf('number');
    expect(p.followUpOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('marks a saved job applied when LinkedIn shows it, dated when LinkedIn says', () => {
    const j = createJob(job(), { match: 70, risk: null, flagCount: 0 });
    const threeDaysAgo = new Date(2026, 10, 27, 12).getTime();
    expect(appliedOnSitePatch(j, threeDaysAgo)).toEqual({
      status: 'applied',
      appliedAt: threeDaysAgo,
      followUpOn: '2026-12-04',
    });
  });

  it('never moves a job backwards or undoes a manual change', () => {
    const j = createJob(job(), { match: 70, risk: null, flagCount: 0 });
    expect(appliedOnSitePatch({ ...j, status: 'interview' }, Date.now())).toBeNull();
    expect(appliedOnSitePatch({ ...j, status: 'rejected' }, Date.now())).toBeNull();
    // Moved back to Saved by hand after being applied: leave it.
    expect(appliedOnSitePatch({ ...j, status: 'saved', appliedAt: Date.now() }, Date.now())).toBeNull();
  });

  it('plans an import of LinkedIn applications without duplicates or moving jobs backwards', () => {
    const now = new Date(2026, 10, 30, 12).getTime();
    const li = (sourceId: string, over: Partial<JobDetails> = {}) =>
      createJob(job({ source: 'linkedin', sourceId, url: '', ...over }), { match: 60, risk: null, flagCount: 0 });
    const saved = li('4000000001', { title: 'Saved Role', company: 'One' });
    const interview = { ...li('4000000002', { title: 'Interview Role', company: 'Two' }), status: 'interview' as const };
    const fromNaukri = createJob(job({ title: 'Data Analyst', company: 'Three Pvt Ltd' }), { match: 50, risk: null, flagCount: 0 });
    const jobs = { [saved.id]: saved, [interview.id]: interview, [fromNaukri.id]: fromNaukri };

    const plan = planImport(
      jobs,
      [
        { sourceId: '4000000001', title: 'Saved Role', company: 'One', daysAgo: 3 },
        { sourceId: '4000000002', title: 'Interview Role', company: 'Two', daysAgo: 10 },
        { sourceId: '4000000003', title: 'Data Analyst', company: 'Three', daysAgo: 1 },
        { sourceId: '4000000004', title: 'New Role', company: 'Four', location: 'Pune, India', daysAgo: 7 },
      ],
      now,
    );
    expect(plan).toMatchObject({ added: 1, updated: 2, already: 1 });
    const byId = Object.fromEntries(plan.writes.map((j) => [j.id, j]));
    expect(byId[saved.id]).toMatchObject({ status: 'applied', appliedAt: now - 3 * 86_400_000, match: 60 });
    // Same role saved from Naukri is updated, not added a second time.
    expect(byId[fromNaukri.id]?.status).toBe('applied');
    expect(byId['linkedin:4000000003']).toBeUndefined();
    expect(byId['linkedin:4000000004']).toMatchObject({
      status: 'applied',
      title: 'New Role',
      location: 'Pune, India',
      url: 'https://www.linkedin.com/jobs/view/4000000004/',
      followUpOn: '2026-11-30',
    });

    // Importing the same page again changes nothing.
    const after = { ...jobs, ...Object.fromEntries(plan.writes.map((j) => [j.id, j])) };
    expect(planImport(after, [{ sourceId: '4000000004', title: 'New Role', company: 'Four' }], now)).toMatchObject({
      writes: [],
      already: 1,
    });
  });

  it('exports CSV with escaping', () => {
    const j = { ...createJob(job({ title: 'Dev, "Senior"' }), { match: 50, risk: null, flagCount: 0 }), notes: 'a\nb' };
    const csv = toCsv([j]);
    expect(csv.split('\n')[1]).toContain('"Dev, ""Senior"""');
  });
});
