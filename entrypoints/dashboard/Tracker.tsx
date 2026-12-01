import { useMemo, useState } from 'react';
import { useJobs } from '@/lib/hooks';
import { isFollowUpDue, statusPatch, toCsv } from '@/lib/jobs';
import { patchJob, removeJob } from '@/lib/storage';
import { shortDate } from '@/lib/text';
import { SOURCE_LABEL, STATUSES, type Job, type Source, type Status } from '@/lib/types';

type Filter = Status | 'all' | 'due';
type Sort = 'newest' | 'match' | 'followup';

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Tracker() {
  const jobs = useJobs();
  const [filter, setFilter] = useState<Filter>('all');
  const [source, setSource] = useState<Source | 'all'>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('newest');

  const all = useMemo(() => Object.values(jobs ?? {}), [jobs]);
  const due = all.filter((j) => isFollowUpDue(j));

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter(
      (j) =>
        (filter === 'all' || (filter === 'due' ? isFollowUpDue(j) : j.status === filter)) &&
        (source === 'all' || j.source === source) &&
        (!q || `${j.title} ${j.company} ${j.location ?? ''}`.toLowerCase().includes(q)),
    );
    const by: Record<Sort, (a: Job, b: Job) => number> = {
      newest: (a, b) => b.savedAt - a.savedAt,
      match: (a, b) => (b.match ?? -1) - (a.match ?? -1),
      followup: (a, b) => (a.followUpOn ?? '9999').localeCompare(b.followUpOn ?? '9999'),
    };
    return list.sort(by[sort]);
  }, [all, filter, source, query, sort]);

  if (!jobs) return null;

  if (!all.length) {
    return (
      <section className="empty">
        <h1 className="page-title">Your tracker is empty</h1>
        <p>
          Open any job on LinkedIn or Naukri. A green Shortlist tab appears on the right edge of the page. Click it,
          then choose <strong>Save to tracker</strong>.
        </p>
        <p>
          Before that, <a href="#profile">add your resume</a> so every job shows how well you match.
        </p>
      </section>
    );
  }

  const count = (s: Status) => all.filter((j) => j.status === s).length;

  return (
    <>
      <section className="pipeline" aria-label="Filter by stage">
        <button type="button" className="stage" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          <span className="stage-n">{all.length}</span>
          <span className="stage-label">All jobs</span>
        </button>
        {STATUSES.map((s) => (
          <button
            type="button"
            key={s.id}
            className="stage"
            data-stage={s.id}
            aria-pressed={filter === s.id}
            onClick={() => setFilter(s.id)}
          >
            <span className="stage-n">{count(s.id)}</span>
            <span className="stage-label">{s.label}</span>
          </button>
        ))}
      </section>

      {due.length > 0 && (
        <button type="button" className="due-strip" aria-pressed={filter === 'due'} onClick={() => setFilter('due')}>
          {due.length === 1 ? '1 application is' : `${due.length} applications are`} due for a follow-up.
          <span className="due-action">{filter === 'due' ? 'Showing them' : 'Show them'}</span>
        </button>
      )}

      <div className="toolbar">
        <input
          className="field toolbar-search"
          type="search"
          placeholder="Search title, company or city"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search saved jobs"
        />
        <select className="field" value={source} onChange={(e) => setSource(e.target.value as Source | 'all')} aria-label="Site">
          <option value="all">All sites</option>
          <option value="linkedin">LinkedIn</option>
          <option value="naukri">Naukri</option>
        </select>
        <select className="field" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="newest">Newest first</option>
          <option value="match">Best match first</option>
          <option value="followup">Follow-up date</option>
        </select>
        <button
          type="button"
          className="btn-quiet toolbar-export"
          onClick={() => download(`shortlist-jobs-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(shown))}
        >
          Export CSV
        </button>
      </div>

      {shown.length ? (
        <ol className="rows">
          {shown.map((j) => (
            <JobRow key={j.id} job={j} />
          ))}
        </ol>
      ) : (
        <p className="none">No saved jobs match these filters.</p>
      )}
    </>
  );
}

function JobRow({ job }: { job: Job }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState(job.notes);
  const due = isFollowUpDue(job);
  const tone = job.match == null ? 'none' : job.match >= 70 ? 'good' : job.match >= 40 ? 'fair' : 'weak';
  const tracksFollowUp = job.status === 'applied' || job.status === 'interview';

  return (
    <li className="row" data-status={job.status}>
      <div className="row-main">
        <a className="row-title" href={job.url} target="_blank" rel="noreferrer">
          {job.title}
        </a>
        <p className="row-sub">
          <span>{job.company || 'Company not set'}</span>
          {job.location && <span className="row-loc">{job.location}</span>}
        </p>
        <p className="row-meta">
          <span className="src" data-source={job.source}>
            {SOURCE_LABEL[job.source]}
          </span>
          <span>Saved {shortDate(job.savedAt)}</span>
          {job.appliedAt && <span>Applied {shortDate(job.appliedAt)}</span>}
          {!!job.flagCount && (
            <span className="row-flags" data-level={job.risk ?? 'low'}>
              {job.flagCount === 1 ? '1 red flag' : `${job.flagCount} red flags`}
            </span>
          )}
        </p>
      </div>

      <div className="row-match" data-tone={tone} title="Resume match when saved">
        {job.match == null ? <span className="row-match-none">No score</span> : <>{job.match}%</>}
      </div>

      <div className="row-actions">
        <select
          className="field row-status"
          value={job.status}
          onChange={(e) => patchJob(job.id, statusPatch(job, e.target.value as Status))}
          aria-label={`Status for ${job.title}`}
        >
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        {tracksFollowUp && (
          <label className="row-follow" data-due={due}>
            <span>{due ? 'Follow up now' : 'Follow up on'}</span>
            <input
              className="field"
              type="date"
              value={job.followUpOn ?? ''}
              onChange={(e) => patchJob(job.id, { followUpOn: e.target.value || undefined })}
            />
          </label>
        )}
        <button type="button" className="row-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide details' : 'Notes and details'}
        </button>
      </div>

      {open && (
        <div className="row-detail">
          <label className="row-notes">
            <span>Notes</span>
            <textarea
              className="field"
              rows={3}
              placeholder="Recruiter name, referral, interview dates…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== job.notes && patchJob(job.id, { notes })}
            />
          </label>
          <dl className="row-facts">
            {job.experience && (
              <>
                <dt>Experience</dt>
                <dd>{job.experience}</dd>
              </>
            )}
            {job.salary && (
              <>
                <dt>Salary</dt>
                <dd>{job.salary}</dd>
              </>
            )}
            {job.postedText && (
              <>
                <dt>Posted</dt>
                <dd>{job.postedText.replace(/^posted:\s*/i, '')}</dd>
              </>
            )}
            {job.applicantsText && (
              <>
                <dt>Applicants</dt>
                <dd>{job.applicantsText}</dd>
              </>
            )}
          </dl>
          {job.description && <p className="row-desc">{job.description.slice(0, 600)}{job.description.length > 600 ? '…' : ''}</p>}
          <div className="row-detail-actions">
            <a className="btn-quiet" href={job.url} target="_blank" rel="noreferrer">
              Open job on {SOURCE_LABEL[job.source]}
            </a>
            <button
              type="button"
              className="btn-quiet danger"
              onClick={() => {
                if (confirm(`Remove "${job.title}" from your tracker?`)) removeJob(job.id);
              }}
            >
              Remove
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
