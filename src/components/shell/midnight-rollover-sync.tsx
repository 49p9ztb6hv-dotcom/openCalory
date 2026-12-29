'use client';

import { useEffect } from 'react';
import { useLoggerStore } from '@/stores/logger-store';

const ROLLOVER_CHECK_INTERVAL_MS = 60_000;

/**
 * Keeps `activeDate` synchronized with local calendar midnight whenever the user
 * is following "Today", without clobbering manual navigation to historical dates.
 */
export function MidnightRolloverSync() {
  useEffect(() => {
    const check = () => {
      useLoggerStore.getState().checkMidnightRollover();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        check();
      }
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(check, ROLLOVER_CHECK_INTERVAL_MS);

    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, []);

  return null;
}
