import { beforeEach, describe, expect, it } from 'vitest';
import { getTodayIsoDate, useLoggerStore } from '@/stores/logger-store';

describe('Task 9: midnight rollover in logger store', () => {
  beforeEach(() => {
    useLoggerStore.setState({
      activeDate: getTodayIsoDate(),
      isFollowingToday: true,
      dateDirection: null,
    });
  });

  it('advances activeDate across midnight when isFollowingToday is true', () => {
    useLoggerStore.setState({ activeDate: '2026-12-29', isFollowingToday: true });
    useLoggerStore.getState().checkMidnightRollover('2026-12-30');
    expect(useLoggerStore.getState().activeDate).toBe('2026-12-30');
    expect(useLoggerStore.getState().isFollowingToday).toBe(true);
  });

  it('does NOT overwrite activeDate when user manually navigated to a past date', () => {
    useLoggerStore.getState().setActiveDate('2026-12-25');
    expect(useLoggerStore.getState().isFollowingToday).toBe(false);
    useLoggerStore.getState().checkMidnightRollover('2026-12-30');
    expect(useLoggerStore.getState().activeDate).toBe('2026-12-25');
  });

  it('re-enables isFollowingToday when user navigates back to today', () => {
    useLoggerStore.getState().setActiveDate('2026-12-25');
    expect(useLoggerStore.getState().isFollowingToday).toBe(false);
    useLoggerStore.getState().setActiveDate(getTodayIsoDate());
    expect(useLoggerStore.getState().isFollowingToday).toBe(true);
  });
});
