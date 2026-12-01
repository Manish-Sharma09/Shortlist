import { useEffect, useState } from 'react';
import { Mark } from '@/components/Mark';
import { Profile } from './Profile';
import { Tracker } from './Tracker';

type View = 'tracker' | 'profile';

const viewFromHash = (): View => (location.hash === '#profile' ? 'profile' : 'tracker');

export function Dashboard() {
  const [view, setView] = useState<View>(viewFromHash);

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.title = view === 'profile' ? 'Your profile · Shortlist' : 'Tracker · Shortlist';
  }, [view]);

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand topbar-brand">
          <Mark size={22} /> Shortlist
        </span>
        <nav className="tabs" aria-label="Sections">
          <a href="#tracker" className="tab" aria-current={view === 'tracker' ? 'page' : undefined}>
            Tracker
          </a>
          <a href="#profile" className="tab" aria-current={view === 'profile' ? 'page' : undefined}>
            Your profile
          </a>
        </nav>
      </header>
      <main className="main">{view === 'profile' ? <Profile /> : <Tracker />}</main>
    </div>
  );
}
