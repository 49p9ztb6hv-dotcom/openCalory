'use client';

import { useEffect } from 'react';
import { installClientErrorCapture } from '@/lib/telemetry/client-errors';

export function ClientErrorMonitor() {
  useEffect(() => installClientErrorCapture(), []);
  return null;
}
