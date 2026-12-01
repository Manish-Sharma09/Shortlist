import { useEffect, useState } from 'react';
import { getJobs, getProfile, watch } from './storage';
import type { Job, Profile } from './types';

function useStored<T>(key: 'jobs' | 'profile', load: () => Promise<T>): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      load()
        .then((v) => alive && setValue(v))
        .catch(() => {
          /* extension was reloaded; this page needs a refresh */
        });
    refresh();
    const stop = watch(key, refresh);
    return () => {
      alive = false;
      stop();
    };
  }, [key]);
  return value;
}

export const useJobs = () => useStored<Record<string, Job>>('jobs', getJobs);
export const useProfile = () => useStored<Profile>('profile', getProfile);
