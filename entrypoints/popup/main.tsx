import '@fontsource-variable/bricolage-grotesque';
import '@/assets/tokens.css';
import './popup.css';
import ReactDOM from 'react-dom/client';
import { browser } from 'wxt/browser';
import { Mark } from '@/components/Mark';
import { LINKEDIN_APPLIED_URL } from '@/lib/extract/linkedin-applied';
import { useJobs, useProfile } from '@/lib/hooks';
import { isFollowUpDue } from '@/lib/jobs';
import { STATUSES } from '@/lib/types';

function open(hash = '') {
  browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') + hash });
  window.close();
}

function importFromLinkedIn() {
  browser.tabs.create({ url: LINKEDIN_APPLIED_URL });
  window.close();
}

function Popup() {
  const jobs = useJobs();
  const profile = useProfile();
  if (!jobs || !profile) return null;

  const all = Object.values(jobs);
  const due = all.filter((j) => isFollowUpDue(j));
  const shown = STATUSES.filter((s) => s.id !== 'rejected');

  return (
    <div className="popup">
      <span className="brand popup-brand">
        <Mark size={20} /> Shortlist
      </span>

      {!profile.resumeText.trim() && (
        <button type="button" className="popup-nudge" onClick={() => open('#profile')}>
          Add your resume to see match scores on every job.
        </button>
      )}

      <dl className="popup-stats">
        {shown.map((s) => (
          <div key={s.id}>
            <dt>{s.label}</dt>
            <dd>{all.filter((j) => j.status === s.id).length}</dd>
          </div>
        ))}
      </dl>

      {due.length > 0 && (
        <div className="popup-due">
          <p>{due.length === 1 ? 'Follow up on this application:' : `Follow up on ${due.length} applications:`}</p>
          <ul>
            {due.slice(0, 3).map((j) => (
              <li key={j.id}>
                <a href={j.url} target="_blank" rel="noreferrer">
                  {j.title}
                </a>
                <span>{j.company}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {all.length === 0 && (
        <p className="popup-hint">Open a job on LinkedIn or Naukri and click the green tab on the right edge to save it.</p>
      )}

      <div className="popup-actions">
        <button type="button" className="btn" onClick={() => open()}>
          Open tracker
        </button>
        <button type="button" className="btn-quiet" onClick={() => open('#profile')}>
          Your profile
        </button>
      </div>

      <button type="button" className="popup-link" onClick={importFromLinkedIn}>
        Import jobs you applied to on LinkedIn
      </button>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(<Popup />);
