import { useEffect, useRef, useState } from 'react';
import { Mark } from '@/components/Mark';
import { LINKEDIN_APPLIED_URL, readAppliedList } from '@/lib/extract';
import { useJobs } from '@/lib/hooks';
import { planImport } from '@/lib/jobs';
import { getJobs, putJobs } from '@/lib/storage';
import type { AppliedListing } from '@/lib/types';
import { openTracker } from './openTracker';

/** The list loads after the page does and changes as you page through it, so keep reading it. */
const SCAN_MS = 2000;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Shown on LinkedIn's My jobs pages: imports the applied jobs listed on screen. After the
 * first import, each page of the list is imported as the person moves to it.
 */
export function ImportPanel() {
  const jobs = useJobs();
  const [open, setOpen] = useState(false);
  const [listings, setListings] = useState<AppliedListing[]>([]);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState({ added: 0, updated: 0 });
  const running = useRef(false);
  const offered = useRef(false);

  useEffect(() => {
    const scan = () => {
      if (document.hidden) return;
      let next: AppliedListing[] = [];
      try {
        next = readAppliedList(document);
      } catch (err) {
        console.warn('[Shortlist] could not read the applied list', err);
      }
      setListings((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    scan();
    const timer = setInterval(scan, SCAN_MS);
    return () => clearInterval(timer);
  }, []);

  const plan = jobs ? planImport(jobs, listings) : null;
  const pending = plan ? plan.added + plan.updated : 0;

  // Open the panel by itself the first time there is something to import.
  useEffect(() => {
    if (pending > 0 && !offered.current) {
      offered.current = true;
      setOpen(true);
    }
  }, [pending]);

  async function runImport(list: AppliedListing[]) {
    if (running.current || !list.length) return;
    running.current = true;
    setBusy(true);
    try {
      // Plan against what's stored now, not the last render, so nothing is counted twice.
      const fresh = planImport(await getJobs(), list);
      await putJobs(fresh.writes);
      setDone((d) => ({ added: d.added + fresh.added, updated: d.updated + fresh.updated }));
      setImporting(true);
      setFailed(false);
    } catch (err) {
      console.warn('[Shortlist] import failed', err);
      setFailed(true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const listKey = listings.map((l) => l.sourceId).join(',');
  useEffect(() => {
    if (importing) void runImport(listings);
  }, [importing, listKey]);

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
        data-tone="none"
        aria-expanded={open}
        aria-label={open ? 'Hide Shortlist' : 'Show Shortlist import'}
        onClick={() => setOpen((o) => !o)}
      >
        <Mark size={20} />
        {pending > 0 && <span className="sl-tab-score">+{pending}</span>}
      </button>

      {open && (
        <section className="sl-panel" role="dialog" aria-label="Import applied jobs">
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
            <div className="sl-pad sl-stack">
              <h2 className="sl-h">Import your LinkedIn applications</h2>

              {listings.length === 0 ? (
                <>
                  <p className="sl-muted">
                    No applied jobs on this page. Open the Applied tab in My jobs. If it's already open, give the list
                    a moment to load.
                  </p>
                  <button
                    type="button"
                    className="sl-btn-quiet"
                    onClick={() => location.assign(LINKEDIN_APPLIED_URL)}
                  >
                    Go to my applied jobs
                  </button>
                </>
              ) : (
                plan && (
                  <p>
                    {plural(listings.length, 'applied job')} on this page: {plan.added} new,{' '}
                    {plan.updated} to move to Applied, {plan.already} already in your tracker.
                  </p>
                )
              )}

              {importing && (
                <p className="sl-ok">
                  Imported {plural(done.added, 'new job')} and moved {done.updated} to Applied. Go to the next page
                  of the list and Shortlist imports that page too.
                </p>
              )}
              {failed && <p>The import didn't finish. Refresh this page and try again.</p>}
            </div>
          </div>

          <footer className="sl-foot">
            {importing ? (
              <button type="button" className="sl-btn-quiet" onClick={() => openTracker()}>
                Open tracker
              </button>
            ) : (
              <button
                type="button"
                className="sl-btn"
                disabled={!pending || busy}
                onClick={() => runImport(listings)}
              >
                {busy ? 'Importing…' : pending ? `Import ${plural(pending, 'job')}` : 'Nothing new to import'}
              </button>
            )}
          </footer>
        </section>
      )}
    </div>
  );
}
