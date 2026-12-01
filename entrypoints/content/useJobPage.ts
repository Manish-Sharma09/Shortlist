import { useEffect, useRef, useState } from 'react';
import { detectJobPage, extractJob, readApplied, type AppliedState } from '@/lib/extract';
import { normalizeTitle } from '@/lib/text';
import type { JobDetails } from '@/lib/types';

export type PageStatus = 'loading' | 'ready' | 'failed';

/** Fired by the content script whenever the site changes URL without a reload. */
export const LOCATION_EVENT = 'shortlist:locationchange';

const POLL_MS = 500;
const MAX_TRIES = 24;
/** How often to look for "Applied" after the job is read, so Easy Apply on this page is noticed. */
const APPLIED_POLL_MS = 2500;

/** A reader bug must not leave the panel on "Reading this job…" forever. */
function safely<T>(read: () => T): T | null {
  try {
    return read();
  } catch (err) {
    console.warn('[Shortlist] could not read this job', err);
    return null;
  }
}

/**
 * Tracks the job on screen. Both sites swap jobs without reloading, and the old job's
 * text can linger for a moment, so we wait until two reads in a row agree and the
 * content differs from the previous job.
 */
export function useJobPage() {
  const [href, setHref] = useState(location.href);
  const [status, setStatus] = useState<PageStatus>('loading');
  const [details, setDetails] = useState<JobDetails | null>(null);
  const [applied, setApplied] = useState<AppliedState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const previous = useRef<JobDetails | null>(null);

  useEffect(() => {
    const onChange = () => setHref(location.href);
    window.addEventListener(LOCATION_EVENT, onChange);
    return () => window.removeEventListener(LOCATION_EVENT, onChange);
  }, []);

  const ref = detectJobPage(href);

  useEffect(() => {
    if (!ref) return;
    let cancelled = false;
    let tries = 0;
    let lastSig = '';
    let timer: ReturnType<typeof setTimeout>;
    let poll: ReturnType<typeof setInterval> | undefined;
    setStatus('loading');
    setDetails(null);
    setApplied(null);

    // Only trust an "Applied" label that sits next to this job's title, not one left
    // over from the job shown before it.
    const checkApplied = (job: JobDetails) => {
      const a = safely(() => readApplied(document, location.href));
      if (!a || normalizeTitle(a.title) !== normalizeTitle(job.title)) return false;
      setApplied(a);
      return true;
    };

    const tick = () => {
      if (cancelled) return;
      tries++;
      const d = safely(() => extractJob(document, location.href));
      const prev = previous.current;
      const stale =
        !!prev && !!d && prev.sourceId !== d.sourceId &&
        prev.title === d.title && prev.description === d.description;
      const sig = d ? `${d.sourceId}|${d.title}|${d.company}|${d.description.length}` : '';
      const complete = !!d && !!d.title && d.description.length > 80 && !stale;

      if (d && ((complete && sig === lastSig) || (tries >= MAX_TRIES && d.title && !stale))) {
        previous.current = d;
        setDetails(d);
        setStatus('ready');
        if (d.source === 'linkedin' && !checkApplied(d)) {
          poll = setInterval(() => {
            if (!document.hidden && checkApplied(d)) clearInterval(poll);
          }, APPLIED_POLL_MS);
        }
        return;
      }
      if (tries >= MAX_TRIES) {
        setStatus('failed');
        return;
      }
      lastSig = sig;
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [ref?.source, ref?.sourceId, attempt]);

  const retry = () => {
    previous.current = null;
    setAttempt((n) => n + 1);
  };

  return { href, ref, status, details, applied, retry };
}
