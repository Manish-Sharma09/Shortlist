import { useEffect, useMemo, useRef, useState } from 'react';
import { useProfile } from '@/lib/hooks';
import { readResumeFile } from '@/lib/resume';
import { findSkills } from '@/lib/skills';
import { putProfile } from '@/lib/storage';
import type { Profile as ProfileData } from '@/lib/types';

const toList = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

const toNumber = (s: string) => (s.trim() === '' || Number.isNaN(Number(s)) ? undefined : Number(s));

export function Profile() {
  const stored = useProfile();
  const [draft, setDraft] = useState<ProfileData | null>(null);
  const [cities, setCities] = useState('');
  const [skip, setSkip] = useState('');
  const [years, setYears] = useState('');
  const [salary, setSalary] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Load once; after that the form is the source of truth until saved.
  useEffect(() => {
    if (stored && !draft) {
      setDraft(stored);
      setCities(stored.preferredLocations.join(', '));
      setSkip(stored.blockedCompanies.join('\n'));
      setYears(stored.yearsExperience?.toString() ?? '');
      setSalary(stored.minSalaryLpa?.toString() ?? '');
    }
  }, [stored, draft]);

  const skills = useMemo(() => (draft ? findSkills(draft.resumeText) : []), [draft?.resumeText]);

  if (!draft) return null;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setReading(true);
    setMessage(null);
    try {
      const text = await readResumeFile(file);
      setDraft((d) => d && { ...d, resumeText: text, resumeFileName: file.name });
      setMessage({ tone: 'ok', text: `Read ${file.name}. Check the text below, then save your profile.` });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : 'Could not read that file.' });
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function save() {
    if (!draft) return;
    const next: ProfileData = {
      ...draft,
      yearsExperience: toNumber(years),
      minSalaryLpa: toNumber(salary),
      preferredLocations: toList(cities),
      blockedCompanies: toList(skip),
    };
    await putProfile(next);
    setDraft(next);
    setMessage({ tone: 'ok', text: 'Profile saved. Match scores now use it.' });
  }

  const words = draft.resumeText.trim() ? draft.resumeText.trim().split(/\s+/).length : 0;

  return (
    <form
      className="profile"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="profile-intro">
        <h1 className="page-title">Your profile</h1>
        <p>
          Shortlist compares every job with your resume and preferences. Everything stays in this browser. Nothing
          is uploaded anywhere.
        </p>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Resume</h2>
          <div className="upload">
            <input
              ref={fileInput}
              type="file"
              accept=".pdf,.txt,.md,application/pdf,text/plain"
              id="resume-file"
              className="visually-hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            <label htmlFor="resume-file" className="btn-quiet">
              {reading ? 'Reading…' : draft.resumeText ? 'Replace with a file' : 'Upload PDF'}
            </label>
          </div>
        </div>
        <p className="card-note">
          {draft.resumeFileName ? `From ${draft.resumeFileName}. ` : ''}
          {words ? `${words.toLocaleString('en-IN')} words. You can edit the text directly.` : 'Upload a PDF, or paste your resume text below.'}
        </p>
        <textarea
          className="field resume-text"
          rows={12}
          value={draft.resumeText}
          placeholder="Paste your resume text here"
          onChange={(e) => setDraft({ ...draft, resumeText: e.target.value })}
          aria-label="Resume text"
        />
        {skills.length > 0 && (
          <>
            <h3 className="card-sub">
              {skills.length} skills Shortlist found on your resume
            </h3>
            <ul className="chips">
              {skills.map((s) => (
                <li key={s} className="chip-have">
                  {s}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card">
        <h2>Preferences</h2>
        <p className="card-note">Used to warn you when a job doesn't fit. Leave any of these empty to skip that check.</p>
        <div className="grid">
          <label className="label">
            <span>Years of experience</span>
            <input className="field" inputMode="decimal" value={years} onChange={(e) => setYears(e.target.value)} placeholder="e.g. 3" />
          </label>
          <label className="label">
            <span>Minimum salary (LPA)</span>
            <input className="field" inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="e.g. 12" />
          </label>
          <label className="label span-2">
            <span>Preferred cities</span>
            <input
              className="field"
              value={cities}
              onChange={(e) => setCities(e.target.value)}
              placeholder="Bengaluru, Pune, Remote"
            />
          </label>
          <label className="label span-2">
            <span>Companies to skip, one per line</span>
            <textarea className="field" rows={3} value={skip} onChange={(e) => setSkip(e.target.value)} />
          </label>
        </div>
      </section>

      <div className="savebar">
        <button type="submit" className="btn">
          Save profile
        </button>
        {message && (
          <p className={`savebar-msg is-${message.tone}`} role="status">
            {message.text}
          </p>
        )}
      </div>
    </form>
  );
}
