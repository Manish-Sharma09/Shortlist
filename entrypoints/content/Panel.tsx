import { useEffect, useRef, useState } from 'react';
import { fitNotes, redFlags, sortFlags, worstLevel } from '@/lib/checks';
import { isLinkedInMyJobs } from '@/lib/extract';
import { useJobs, useProfile } from '@/lib/hooks';
import { appliedOnSitePatch, createJob, findTwin, jobIdOf, statusLabel, statusPatch } from '@/lib/jobs';
import { matchJob } from '@/lib/match';
import { patchJob, putJob } from '@/lib/storage';
import { shortDate } from '@/lib/text';
import { SOURCE_LABEL, STATUSES, type Flag, type Status } from '@/lib/types';
import { Mark } from '@/components/Mark';
import { ImportPanel } from './ImportPanel';
import { openTracker } from './openTracker';
import { useJobPage } from './useJobPage';

const DAY_MS = 86_400_000;

function FlagList({ flags }: { flags: Flag[] }) {
  return (
    <ul className="sl-flags">
      {flags.map((f, i) => (
        <li key={i} className={`sl-flag is-${f.level}`}>
          {f.text}
        </li>
      ))}
    </ul>
  );
}

export function Panel() {
  const page = useJobPage();
  const jobs = useJobs();
  const profile = useProfile();
  const [open, setOpen] = useState(false);
  const [edits, setEdits] = useState<{ title?: string; company?: string }>({});
  const [saving, setSaving] = useState(false);

  const autoMarked = useRef(new Set<string>());
  const filled = useRef(new Set<string>());

  useEffect(() => setEdits({}), [page.ref?.sourceId]);

  const base = page.ref && page.details?.sourceId === page.ref.sourceId ? page.details : null;
  const saved = base && jobs ? jobs[jobIdOf(base)] : undefined;
  const details = base
    ? saved
      ? { ...base, title: saved.title, company: saved.company }
      : { ...base, ...Object.fromEntries(Object.entries(edits).filter(([, v]) => v != null)) }
    : null;

  const twin = details && jobs ? findTwin(jobs, details) : undefined;
  const hasResume = !!profile?.resumeText.trim();
  const match = details && profile ? matchJob(details, profile.resumeText) : null;
  const flags = details && profile ? sortFlags(redFlags(details, profile)) : [];
  const fit = details && profile ? sortFlags(fitNotes(details, profile)) : [];
  const risk = worstLevel(flags);
  const score = match?.score ?? null;
  const tone = score == null ? 'none' : score >= 70 ? 'good' : score >= 40 ? 'fair' : 'weak';

  // LinkedIn shows this job as applied: record it, once per job per page visit. A job saved
  // from the other site for the same role is updated instead of saving a duplicate.
  useEffect(() => {
    if (!details || !page.applied || !jobs || !profile) return;
    const id = jobIdOf(details);
    if (autoMarked.current.has(id)) return;
    autoMarked.current.add(id);
    const appliedAt = Date.now() - (page.applied.daysAgo ?? 0) * DAY_MS;
    const target = jobs[id] ?? twin;
    if (target) {
      const patch = appliedOnSitePatch(target, appliedAt);
      if (patch) void patchJob(target.id, patch);
    } else {
      const job = createJob(details, { match: score, risk, flagCount: flags.length });
      void putJob({ ...job, ...statusPatch(job, 'applied', appliedAt) });
    }
  });

  // Jobs imported from LinkedIn's Applied list have no description: fill it in when the job is opened.
  useEffect(() => {
    if (!base || !saved || saved.description || !base.description || !profile) return;
    if (filled.current.has(saved.id)) return;
    filled.current.add(saved.id);
    void patchJob(saved.id, {
      location: saved.location ?? base.location,
      experience: base.experience,
      salary: base.salary,
      postedText: base.postedText,
      postedDaysAgo: base.postedDaysAgo,
      reposted: base.reposted,
      applicants: base.applicants,
      applicantsText: base.applicantsText,
      validThrough: base.validThrough,
      keySkills: base.keySkills,
      description: base.description,
      match: score,
      risk,
      flagCount: flags.length,
    });
  });

  if (!page.ref) return isLinkedInMyJobs(page.href) ? <ImportPanel /> : null;

  async function save() {
    if (!details) return;
    setSaving(true);
    try {
      await putJob(
        createJob(details, { match: score, risk, flagCount: flags.length }),
      );
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(s: Status) {
    if (saved) await patchJob(saved.id, statusPatch(saved, s));
  }

  return (
    <div
      className="sl"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        className="sl-tab"
        data-open={open}
        data-tone={tone}
        aria-expanded={open}
        aria-label={open ? 'Hide Shortlist' : 'Show Shortlist job check'}
        onClick={() => setOpen((o) => !o)}
      >
        <Mark size={20} />
        {score != null && <span className="sl-tab-score">{score}%</span>}
        {saved && <span className="sl-tab-saved">{statusLabel(saved.status)}</span>}
        {risk === 'high' && <span className="sl-tab-alert" title="Has red flags" />}
      </button>

      {open && (
        <section className="sl-panel" role="dialog" aria-label="Shortlist">
          <header className="sl-head">
            <span className="sl-brand">
              <Mark /> Shortlist
            </span>
            <button type="button" className="sl-close" onClick={() => setOpen(false)} aria-label="Close">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </header>

          <div className="sl-body">
            {page.status === 'loading' && <p className="sl-muted sl-pad">Reading this job…</p>}

            {page.status === 'failed' && (
              <div className="sl-pad sl-stack">
                <p>Couldn't read this job. Make sure the full job is showing, then try again.</p>
                <button type="button" className="sl-btn-quiet" onClick={page.retry}>
                  Read job again
                </button>
              </div>
            )}

            {details && match && (
              <>
                <div className="sl-job">
                  <input
                    className="sl-title"
                    value={details.title}
                    readOnly={!!saved}
                    aria-label="Job title"
                    onChange={(e) => setEdits((x) => ({ ...x, title: e.target.value }))}
                  />
                  <input
                    className="sl-company"
                    value={details.company}
                    readOnly={!!saved}
                    placeholder="Add company name"
                    aria-label="Company"
                    onChange={(e) => setEdits((x) => ({ ...x, company: e.target.value }))}
                  />
                  <ul className="sl-facts">
                    <li className="sl-source" data-source={details.source}>
                      {SOURCE_LABEL[details.source]}
                    </li>
                    {details.location && <li>{details.location}</li>}
                    {details.experience && <li>{details.experience}</li>}
                    {details.salary && <li>{details.salary}</li>}
                    {details.postedText && <li>{details.postedText.replace(/^posted:\s*/i, 'Posted ')}</li>}
                  </ul>
                  {twin && (
                    <p className="sl-twin">
                      You saved this role from {SOURCE_LABEL[twin.source]} on {shortDate(twin.savedAt)}.
                      It's marked {statusLabel(twin.status).toLowerCase()}.
                    </p>
                  )}
                </div>

                <section className="sl-section">
                  <h2 className="sl-h">Resume match</h2>
                  {!hasResume ? (
                    <div className="sl-stack">
                      <p className="sl-muted">Add your resume once to see how well you match every job.</p>
                      <button type="button" className="sl-btn-quiet" onClick={() => openTracker('#profile')}>
                        Add your resume
                      </button>
                    </div>
                  ) : score == null ? (
                    <p className="sl-muted">
                      This description names fewer than 3 skills Shortlist recognises, so there's no score.
                    </p>
                  ) : (
                    <div className="sl-score" data-tone={tone}>
                      <span className="sl-score-num">
                        {score}
                        <span className="sl-score-pct">%</span>
                      </span>
                      <span className="sl-score-label">
                        {match.matched.length} of {match.jobSkills.length} skills this job asks for are on your
                        resume.
                      </span>
                    </div>
                  )}

                  {hasResume && match.matched.length > 0 && (
                    <>
                      <h3 className="sl-sub">On your resume</h3>
                      <ul className="sl-chips">
                        {match.matched.map((s) => (
                          <li key={s} className="sl-chip is-have">
                            {s}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}

                  {match.missing.length > 0 && (
                    <>
                      <h3 className="sl-sub">{hasResume ? 'Missing from your resume' : 'Skills this job asks for'}</h3>
                      <ul className="sl-chips">
                        {match.missing.map((s) => (
                          <li key={s} className={`sl-chip ${hasResume ? 'is-missing' : ''}`}>
                            {s}
                          </li>
                        ))}
                      </ul>
                      {hasResume && (
                        <p className="sl-hint">Add the ones you really have, using the same words as the job.</p>
                      )}
                    </>
                  )}

                  {fit.length > 0 && <FlagList flags={fit} />}
                </section>

                <section className="sl-section">
                  <h2 className="sl-h">Red flags</h2>
                  {flags.length ? <FlagList flags={flags} /> : <p className="sl-ok">No red flags found.</p>}
                </section>
              </>
            )}
          </div>

          {details && (
            <footer className="sl-foot">
              {saved && page.applied && saved.status === 'applied' && (
                <p className="sl-auto">LinkedIn shows you applied, so Shortlist marked this job Applied.</p>
              )}
              {saved ? (
                <div className="sl-saved">
                  <label className="sl-status">
                    <span>Status</span>
                    <select value={saved.status} onChange={(e) => changeStatus(e.target.value as Status)}>
                      {STATUSES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="sl-btn-quiet" onClick={() => openTracker()}>
                    Open tracker
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="sl-btn"
                  disabled={saving || !details.title.trim()}
                  onClick={save}
                >
                  {saving ? 'Saving…' : 'Save to tracker'}
                </button>
              )}
            </footer>
          )}
        </section>
      )}
    </div>
  );
}
