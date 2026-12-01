// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { detectJobPage, extractJob, isLinkedInMyJobs, readApplied, readAppliedList } from '../lib/extract';

function doc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

const LONG = 'Build and ship features in React, TypeScript and Node.js. Work with the product team. '.repeat(4);

describe('detectJobPage', () => {
  it('recognises LinkedIn job URLs', () => {
    expect(detectJobPage('https://www.linkedin.com/jobs/view/4012345678/?trk=x')?.sourceId).toBe('4012345678');
    expect(detectJobPage('https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=react')?.url).toBe(
      'https://www.linkedin.com/jobs/view/4012345678/',
    );
    expect(detectJobPage('https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678')).not.toBeNull();
    expect(detectJobPage('https://www.linkedin.com/feed/')).toBeNull();
  });

  it('recognises Naukri job URLs', () => {
    const ref = detectJobPage(
      'https://www.naukri.com/job-listings-react-developer-acme-bengaluru-3-to-5-years-251124501234?src=jobsearchDesk',
    );
    expect(ref).toEqual({
      source: 'naukri',
      sourceId: '251124501234',
      url: 'https://www.naukri.com/job-listings-react-developer-acme-bengaluru-3-to-5-years-251124501234',
    });
    expect(detectJobPage('https://www.naukri.com/react-jobs-in-bangalore')).toBeNull();
  });
});

describe('extractJob', () => {
  it('reads a LinkedIn job from the page', () => {
    const d = doc(`
      <main>
        <div class="job-details-jobs-unified-top-card__container--two-pane">
          <div class="job-details-jobs-unified-top-card__company-name"><a href="/company/acme/">Acme</a></div>
          <div class="job-details-jobs-unified-top-card__job-title"><h1>Frontend Engineer</h1></div>
          <div class="job-details-jobs-unified-top-card__primary-description-container">
            Bengaluru, Karnataka, India · Reposted 3 weeks ago · Over 100 people clicked apply
          </div>
          <button>₹15L/yr - ₹25L/yr</button>
        </div>
        <div id="job-details"><h2>About the job</h2><p>${LONG}</p></div>
      </main>`);
    const job = extractJob(d, 'https://www.linkedin.com/jobs/search/?currentJobId=4012345678');
    expect(job).toMatchObject({
      source: 'linkedin',
      sourceId: '4012345678',
      title: 'Frontend Engineer',
      company: 'Acme',
      location: 'Bengaluru, Karnataka, India',
      postedDaysAgo: 21,
      reposted: true,
      applicants: 100,
      salary: '₹15L/yr - ₹25L/yr',
    });
    expect(job?.description).toContain('TypeScript');
  });

  it('reads a Naukri job, using JSON-LD only to fill gaps', () => {
    const ld = {
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: 'React Developer',
      hiringOrganization: { '@type': 'Organization', name: 'Acme Software' },
      validThrough: '2099-01-01',
      jobLocation: [{ '@type': 'Place', address: { addressLocality: 'Bengaluru' } }],
    };
    const d = doc(`
      <script type="application/ld+json">${JSON.stringify(ld)}</script>
      <section class="styles_job-header-container__abc">
        <h1 class="styles_jd-header-title__rZwM1">React Developer</h1>
        <div class="styles_jd-header-comp-name__MvqAI"><a href="/acme-jobs">Acme Software</a><span>3.9</span><span>120 Reviews</span></div>
        <div class="styles_jhc__exp__k_giM"><span>3 - 5 years</span></div>
        <div class="styles_jhc__salary__jdfEC"><span>12-18 Lacs P.A.</span></div>
        <div class="styles_jhc__stat__PgY67"><label>Posted:</label> <span>4 days ago</span></div>
        <div class="styles_jhc__stat__PgY67"><label>Applicants:</label> <span>100+</span></div>
      </section>
      <section class="styles_job-desc-container__txpYf"><div class="styles_JDC__dang-inner-html__h0K4t">${LONG}</div>
        <div class="styles_key-skill__GIPn_"><div>Key Skills</div><a><span>React.js</span></a><a><span>Redux</span></a></div>
      </section>`);
    const job = extractJob(d, 'https://www.naukri.com/job-listings-react-developer-acme-bengaluru-3-to-5-years-251124501234');
    expect(job).toMatchObject({
      source: 'naukri',
      title: 'React Developer',
      company: 'Acme Software',
      experience: '3 - 5 years',
      salary: '12-18 Lacs P.A.',
      postedDaysAgo: 4,
      applicants: 100,
      location: 'Bengaluru',
      validThrough: '2099-01-01',
    });
    expect(job?.keySkills).toEqual(['React.js', 'Redux']);
  });

  it('reads the redesigned LinkedIn job page, which has scrambled class names', () => {
    const d = doc(`
      <head><title>(25) Software Engineer | Accenture Federal Services | LinkedIn</title></head>
      <body>
        <h1 class="_x9">LinkedIn</h1>
        <div class="_a1b2">
          <div class="_c3"><a href="/company/afs/life/"><img alt=""></a> <a href="/company/afs/">Accenture Federal Services</a></div>
          <div class="_d4"><p class="_e5">Software Engineer</p></div>
          <p class="_f6"><span>Gurugram, Haryana, India</span> · <span>2 days ago</span> · <span>Over 100 applicants</span></p>
          <button>Apply</button> <button>Save</button>
        </div>
        <div class="_g7">
          <div class="_h8">About the job</div>
          <div class="_i9">${LONG}<button>… more</button></div>
        </div>
      </body>`);
    const job = extractJob(d, 'https://www.linkedin.com/jobs/view/4490530618/?alternateChannel=search');
    expect(job).toMatchObject({
      sourceId: '4490530618',
      title: 'Software Engineer',
      company: 'Accenture Federal Services',
      location: 'Gurugram, Haryana, India',
      postedDaysAgo: 2,
      applicants: 100,
    });
    expect(job?.description).toContain('TypeScript');
    expect(job?.description).not.toMatch(/about the job|more$/i);
  });

  it('reads the job title and company from the LinkedIn tab title', async () => {
    const { fromDocTitle } = await import('../lib/extract/linkedin');
    expect(fromDocTitle('(3) Frontend Engineer | React | Acme | LinkedIn')).toEqual({
      title: 'Frontend Engineer | React',
      company: 'Acme',
    });
    expect(fromDocTitle('Frontend Engineer | Acme | LinkedIn')?.company).toBe('Acme');
    expect(fromDocTitle('(3) React jobs in Gurugram | LinkedIn')).toBeNull();
    expect(fromDocTitle('Feed | LinkedIn')).toBeNull();
  });

  it('picks the title in the details pane, not the same title in the job list', () => {
    const d = doc(`
      <head><title>Frontend Engineer | Acme | LinkedIn</title></head>
      <body>
        <ul class="_list"><li><p>Frontend Engineer</p><p>Acme</p><p>Pune, Maharashtra, India</p><p>Applied</p></li></ul>
        <div class="_pane">
          <div class="_card">
            <p>Frontend Engineer</p>
            <p>Bengaluru, Karnataka, India · 1 week ago · 40 applicants</p>
          </div>
          <h2>About the job</h2><div>${LONG}</div>
        </div>
      </body>`);
    const href = 'https://www.linkedin.com/jobs/search/?currentJobId=4012345678';
    expect(extractJob(d, href)?.location).toBe('Bengaluru, Karnataka, India');
    // "Applied" on the list item belongs to the list, not this job's details.
    expect(readApplied(d, href)).toBeNull();
  });
});

describe('readApplied', () => {
  const VIEW = 'https://www.linkedin.com/jobs/view/4012345678/';

  it('sees "Applied 3 days ago" in the details pane of the old layout', () => {
    const d = doc(`
      <ul class="jobs-search-results"><li><a>Other Job</a><span>Applied</span></li></ul>
      <div class="jobs-search__job-details">
        <div class="job-details-jobs-unified-top-card__job-title"><h1>Frontend Engineer</h1></div>
        <div class="job-details-jobs-unified-top-card__primary-description-container">Gurugram, Haryana, India · 1 week ago</div>
        <div class="artdeco-inline-feedback"><span class="artdeco-inline-feedback__message">Applied 3 days ago <a>See application</a></span></div>
        <div id="job-details"><h2>About the job</h2>${LONG}</div>
      </div>`);
    expect(readApplied(d, VIEW)).toEqual({ title: 'Frontend Engineer', daysAgo: 3 });
    // The applied line is not the posted date.
    expect(extractJob(d, VIEW)?.postedDaysAgo).toBe(7);
  });

  it('sees the time when it sits in its own element', () => {
    const d = doc(`
      <head><title>Frontend Engineer | Acme | LinkedIn</title></head>
      <div><p>Frontend Engineer</p><span>Applied</span> <span>50 minutes ago</span></div>
      <div><h2>About the job</h2>${LONG}</div>`);
    expect(readApplied(d, VIEW)).toEqual({ title: 'Frontend Engineer', daysAgo: 0 });
  });

  it('sees an "Applied" button in place of Apply on the redesigned page', () => {
    const d = doc(`
      <head><title>Frontend Engineer | Acme | LinkedIn</title></head>
      <div class="_a1"><p class="_t">Frontend Engineer</p><p>Remote · 2 days ago</p></div>
      <div class="_b2"><button><span>Applied</span></button></div>
      <div class="_c3"><div>About the job</div><div>${LONG}</div></div>`);
    expect(readApplied(d, VIEW)?.title).toBe('Frontend Engineer');
  });

  it('is not fooled by job titles or companies that start with "Applied"', () => {
    const d = doc(`
      <head><title>Applied Scientist | Applied Materials | LinkedIn</title></head>
      <div><p>Applied Scientist</p><a href="/company/am/">Applied Materials</a><p>Bengaluru, India · 2 days ago</p></div>
      <div><h2>About the job</h2>${LONG}</div>`);
    expect(readApplied(d, VIEW)).toBeNull();
  });

  it('only reads LinkedIn', () => {
    const d = doc(`<h1 class="jd-header-title">React Dev</h1><span>Applied 2 days ago</span>`);
    expect(readApplied(d, 'https://www.naukri.com/job-listings-react-dev-251124509999')).toBeNull();
  });
});

describe('extractJob (JSON-LD)', () => {
  it('ignores JSON-LD that belongs to a different job', () => {
    const ld = { '@type': 'JobPosting', title: 'Old Job', hiringOrganization: 'Old Co', validThrough: '2000-01-01' };
    const d = doc(`
      <script type="application/ld+json">${JSON.stringify(ld)}</script>
      <h1 class="jd-header-title">New Job</h1><div class="job-desc-container">${LONG}</div>`);
    const job = extractJob(d, 'https://www.naukri.com/job-listings-new-job-251124509999');
    expect(job?.title).toBe('New Job');
    expect(job?.validThrough).toBeUndefined();
  });
});

describe('readAppliedList', () => {
  it('knows the My jobs pages', () => {
    expect(isLinkedInMyJobs('https://www.linkedin.com/my-items/saved-jobs/?cardType=APPLIED')).toBe(true);
    expect(isLinkedInMyJobs('https://www.linkedin.com/jobs/view/4012345678/')).toBe(false);
    expect(isLinkedInMyJobs('https://www.naukri.com/my-items/')).toBe(false);
  });

  it('reads the applied jobs on the page and skips everything else', () => {
    const d = doc(`
      <main>
        <ul>
          <li>
            <div>
              <a href="https://www.linkedin.com/jobs/view/4011111111/?refId=x"><img alt="Acme logo"></a>
              <div><a href="https://www.linkedin.com/jobs/view/4011111111/"><span aria-hidden="true">Frontend Engineer</span><span class="visually-hidden">Frontend Engineer with verification</span></a></div>
              <div>Acme Software</div>
              <div>Gurugram, Haryana, India (On-site)</div>
              <div>Applied 3d ago</div>
            </div>
          </li>
          <li>
            <div>
              <div><a href="/jobs/view/4022222222/">Applied Scientist</a></div>
              <div>Applied Materials</div>
              <div>Bengaluru, Karnataka, India</div>
              <div>Application viewed</div>
              <div>Applied 2w ago</div>
            </div>
          </li>
          <li>
            <div>
              <div><a href="/jobs/view/4033333333/">Saved Role</a></div>
              <div>Not Applied Co</div>
              <div>Posted 2d ago</div>
            </div>
          </li>
          <li>
            <div>
              <div><a href="/jobs/view/4044444444/">Backend Engineer</a></div>
              <div>Remote Co</div>
              <div>Remote</div>
              <span>Applied</span>
              <span>1mo ago</span>
            </div>
          </li>
        </ul>
        <aside><div><a href="/jobs/view/4099999999/">Recommended Job</a></div><div>Some Co</div></aside>
      </main>`);
    expect(readAppliedList(d)).toEqual([
      {
        sourceId: '4011111111',
        title: 'Frontend Engineer',
        company: 'Acme Software',
        location: 'Gurugram, Haryana, India (On-site)',
        daysAgo: 3,
      },
      {
        sourceId: '4022222222',
        title: 'Applied Scientist',
        company: 'Applied Materials',
        location: 'Bengaluru, Karnataka, India',
        daysAgo: 14,
      },
      { sourceId: '4044444444', title: 'Backend Engineer', company: 'Remote Co', location: 'Remote', daysAgo: 30 },
    ]);
  });
});
