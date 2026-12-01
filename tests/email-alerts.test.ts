/// <reference types="node" />
import fs from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

// Code.gs is plain Apps Script (no modules), so load it into a sandbox and use its globals.
const code = fs.readFileSync(new URL('../email-alerts/Code.gs', import.meta.url), 'utf8');
const gs: Record<string, any> = {};
vm.createContext(gs);
vm.runInContext(code, gs);

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));

const LINKEDIN_HTML = `<html><head><style>.x{color:red}</style><title>Alert</title></head><body>
<table>
 <tr><td><a href="https://www.linkedin.com/comm/jobs/alerts?midToken=x">Your job alert for react developer</a></td></tr>
 <tr><td>30+ new jobs match your preferences.&#8204;&nbsp;&#847;</td></tr>
 <tr><td>
  <table><tr>
   <td><a href="https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc%3D%3D&amp;refId=xyz&amp;lipi=urn"><img alt="Razorpay logo" src="https://media.licdn.com/x.png"></a></td>
   <td><a href="https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc%3D%3D&amp;refId=xyz">Senior Frontend Engineer</a>
       <p>Razorpay &middot; Bengaluru, Karnataka, India (Hybrid)</p>
       <p>Actively recruiting</p>
       <p>3 connections work here</p></td>
  </tr></table>
  <table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4019999999/?trackingId=def"><table><tr><td>Software Engineer II, Web</td></tr><tr><td>Swiggy · Bengaluru, Karnataka, India</td></tr><tr><td>Easy Apply</td></tr></table></a></td></tr></table>
  <table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4011111111/">React Developer&nbsp;&ndash;&nbsp;Remote</a><p>Quick Staffing Solutions &middot; India (Remote)</p><p>Promoted</p></td></tr></table>
 </td></tr>
 <tr><td><a href="https://www.linkedin.com/comm/jobs/search/?keywords=react">See all jobs</a></td></tr>
 <tr><td>You are receiving Job Alert emails. <a href="https://www.linkedin.com/comm/jobs/alerts">Manage job alerts</a>
   <a href="https://www.linkedin.com/comm/psettings/email-unsubscribe?x=1">Unsubscribe</a></td></tr>
</table></body></html>`;

const NAUKRI_HTML = `<div><a href="https://www.naukri.com/mnjuser/homepage?src=alert">Naukri</a></div>
<p>Hi Priya, here are jobs matching your profile</p>
<table>
 <tr><td><a href="https://www.naukri.com/job-listings-frontend-developer-talentbridge-consultants-bengaluru-3-to-6-years-251124509876?src=jobalert&amp;sid=123">Frontend Developer</a></td></tr>
 <tr><td>TalentBridge Consultants</td></tr>
 <tr><td>3.6 | 48 Reviews</td></tr>
 <tr><td>3-6 Yrs</td><td>8-11 Lacs PA</td><td>Bengaluru</td></tr>
 <tr><td>Posted: 2 days ago</td></tr>
</table>
<table>
 <tr><td><a href="https://www.naukri.com/nlogin/login?URL=https%3A%2F%2Fwww.naukri.com%2Fjob-listings-react-js-developer-infosys-pune-4-to-8-years-251124501111%3Fsrc%3Dalert">React.js Developer</a></td></tr>
 <tr><td>Infosys Limited</td></tr><tr><td>4-8 Yrs</td><td>Not disclosed</td><td>Pune, Hyderabad</td></tr>
</table>
<table>
 <tr><td><a href="https://click.naukri.com/track?u=abc123">UI Engineer</a></td></tr>
 <tr><td>Zoho</td></tr><tr><td>2-5 Yrs</td><td>Chennai</td></tr>
</table>
<a href="https://www.naukri.com/recommendedjobs">View all jobs</a>
<a href="https://www.naukri.com/mnjuser/settings/unsubscribe">Unsubscribe</a>`;

const LINKEDIN_TEXT = `Your job alert for react developer in Bengaluru
30+ new jobs match your preferences.

Senior Frontend Engineer
Razorpay
Bengaluru, Karnataka, India
View job: https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc

---------------------------------------------------------

Software Engineer II, Web
Swiggy
Bengaluru, Karnataka, India
Actively recruiting
View job: https://www.linkedin.com/comm/jobs/view/4019999999/?trackingId=def

See all jobs: https://www.linkedin.com/comm/jobs/search/?keywords=react`;

const settings = (over: Record<string, unknown> = {}) => gs.parseSettings({ exclude: 'intern', ...over });

describe('LinkedIn alert emails', () => {
  it('reads every job card from the HTML', () => {
    const jobs = plain(gs.parseEmail('LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>', LINKEDIN_HTML, ''));
    expect(jobs.map((j: any) => [j.id, j.title, j.company, j.location])).toEqual([
      ['4012345678', 'Senior Frontend Engineer', 'Razorpay', 'Bengaluru, Karnataka, India (Hybrid)'],
      ['4019999999', 'Software Engineer II, Web', 'Swiggy', 'Bengaluru, Karnataka, India'],
      ['4011111111', 'React Developer – Remote', 'Quick Staffing Solutions', 'India (Remote)'],
    ]);
    expect(jobs[0].url).toBe('https://www.linkedin.com/jobs/view/4012345678/');
    expect(jobs[0].key).toBe('linkedin:4012345678');
  });

  it('falls back to the plain-text version', () => {
    const jobs = plain(gs.parseEmail('jobalerts-noreply@linkedin.com', '', LINKEDIN_TEXT));
    expect(jobs.map((j: any) => [j.title, j.company, j.location])).toEqual([
      ['Senior Frontend Engineer', 'Razorpay', 'Bengaluru, Karnataka, India'],
      ['Software Engineer II, Web', 'Swiggy', 'Bengaluru, Karnataka, India'],
    ]);
  });
});

describe('Naukri alert emails', () => {
  it('reads direct links, login redirects and tracking links', () => {
    const jobs = plain(gs.parseEmail('Naukri <naukrialerts@naukri.com>', NAUKRI_HTML, ''));
    expect(jobs).toHaveLength(3);
    expect(jobs[0]).toMatchObject({
      id: '251124509876',
      title: 'Frontend Developer',
      company: 'TalentBridge Consultants',
      experience: '3-6 Yrs',
      salary: '8-11 Lacs PA',
      location: 'Bengaluru',
      posted: 'Posted: 2 days ago',
      url: 'https://www.naukri.com/job-listings-frontend-developer-talentbridge-consultants-bengaluru-3-to-6-years-251124509876',
    });
    expect(jobs[1]).toMatchObject({
      id: '251124501111',
      title: 'React.js Developer',
      company: 'Infosys Limited',
      salary: 'Not disclosed',
      location: 'Pune, Hyderabad',
    });
    expect(jobs[2]).toMatchObject({ id: null, title: 'UI Engineer', company: 'Zoho', location: 'Chennai' });
    expect(jobs[2].key).toBe('naukri:zoho|ui engineer|chennai');
  });

  it('ignores mail from other senders', () => {
    expect(gs.parseEmail('someone@example.com', NAUKRI_HTML, '')).toHaveLength(0);
  });
});

describe('filters', () => {
  const job = (over: Record<string, unknown> = {}) => ({
    source: 'naukri', title: 'Frontend Developer', company: 'Acme', location: 'Bengaluru',
    experience: '3-5 Yrs', salary: '12-18 Lacs P.A.', posted: '2 days ago', ...over,
  });

  it('keeps a job that passes every rule', () => {
    expect(plain(gs.checkJob(job(), settings({ include: 'frontend, react', cities: 'Bangalore', minSalary: 10, years: 3 })))).toEqual({ flags: [] });
  });

  it('skips by title, company, city, salary and experience', () => {
    const s = settings({ include: 'frontend', skipCompanies: 'Acme', cities: 'Pune', minSalary: 20, years: 0 });
    expect(gs.checkJob(job({ title: 'Backend Developer' }), s).skip).toBe('title');
    expect(gs.checkJob(job({ title: 'Frontend Intern' }), s).skip).toBe('title');
    expect(gs.checkJob(job(), s).skip).toBe('company');
    expect(gs.checkJob(job({ company: 'Beta' }), s).skip).toBe('city');
    expect(gs.checkJob(job({ company: 'Beta', location: 'Pune' }), s).skip).toBe('salary');
    expect(gs.checkJob(job({ company: 'Beta', location: 'Pune', salary: '' }), s).skip).toBe('experience');
  });

  it('always keeps remote jobs and flags agencies', () => {
    const s = settings({ cities: 'Pune' });
    expect(plain(gs.checkJob(job({ location: 'India (Remote)', company: 'Quick Staffing Solutions' }), s))).toEqual({
      flags: ['Recruitment agency'],
    });
    expect(gs.checkJob(job({ company: 'Quick Staffing Solutions' }), settings({ skipAgencies: 'Yes' })).skip).toBe('agency');
    expect(plain(gs.checkJob(job({ company: 'Tata Consultancy Services' }), s))).toEqual({ skip: 'city' });
  });

  it('reads settings typed in the sheet', () => {
    expect(plain(settings({ cities: 'Bangalore, Gurgaon', digestHour: '25', archive: 'yes', minSalary: '' }))).toMatchObject({
      cities: ['bengaluru', 'gurugram'],
      digestHour: 23,
      archive: true,
      minSalary: null,
      firstRunDays: 7,
    });
  });
});

describe('duplicates and safety', () => {
  it('treats the same role on both sites as one job', () => {
    expect(gs.roleKey({ company: 'Acme Software Pvt. Ltd.', title: 'Frontend Developer', location: 'Bangalore, Karnataka, India' })).toBe(
      gs.roleKey({ company: 'ACME Software', title: 'Frontend developer', location: 'Bengaluru' }),
    );
  });

  it('never lets email text become a formula', () => {
    expect(gs.safeCell('=IMPORTXML("http://x")')).toBe('\'=IMPORTXML("http://x")');
    expect(gs.safeCell('+91 Developer')).toBe("'+91 Developer");
    expect(gs.safeCell('React Developer')).toBe('React Developer');
  });

  it('escapes the digest and links only https job URLs', () => {
    const html: string = gs.buildDigestHtml(
      [
        { source: 'linkedin', title: '<b>Dev</b>', company: 'A&B', location: 'Pune', url: 'https://www.linkedin.com/jobs/view/1/', flags: '' },
        { source: 'naukri', title: 'UI Engineer', company: 'Zoho', url: 'javascript:alert(1)', flags: 'Recruitment agency' },
      ],
      'https://docs.google.com/spreadsheets/d/x',
    );
    expect(html).toContain('&lt;b&gt;Dev&lt;/b&gt;');
    expect(html).toContain('A&amp;B');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('Check before applying');
    expect(gs.digestSubject([{ source: 'linkedin' }, { source: 'naukri' }])).toBe('2 new jobs from LinkedIn and Naukri');
  });
});
