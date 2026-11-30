import {
  getWorkingDatesInRange,
  filterValidLeaveDates,
  calculateLeaveDays,
  calculateLeaveBreakdown
} from './leaveService';

describe('leaveService date & source breakdown helpers', () => {
  const holidays = ['2026-11-09', '2026-11-10']; // Deepavali Mon & Tue

  test('getWorkingDatesInRange excludes Sat, Sun, and holidays (Nov 4 to Nov 20 = 11 working days)', () => {
    const dates = getWorkingDatesInRange('2026-11-04', '2026-11-20', holidays);
    expect(dates).toEqual([
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
      // Nov 7 (Sat), Nov 8 (Sun), Nov 9-10 (Deepavali) excluded
      '2026-11-11',
      '2026-11-12',
      '2026-11-13',
      // Nov 14 (Sat), Nov 15 (Sun) excluded
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20'
    ]);
    expect(calculateLeaveDays('2026-11-04', '2026-11-20', false, holidays)).toBe(11);
  });

  test('filterValidLeaveDates deduplicates, sorts, and removes weekends/holidays', () => {
    const picked = [
      '2026-11-20',
      '2026-11-07', // Sat
      '2026-11-08', // Sun
      '2026-11-09', // Holiday
      '2026-11-04',
      '2026-11-04', // duplicate
      '2026-11-05'
    ];
    expect(filterValidLeaveDates(picked, holidays)).toEqual([
      '2026-11-04',
      '2026-11-05',
      '2026-11-20'
    ]);
  });

  test('calculateLeaveBreakdown: Comp Off only within limit', () => {
    const res = calculateLeaveBreakdown(2, 5, 10, 0, true, false);
    expect(res.isValid).toBe(true);
    expect(res.compOffToUse).toBe(2);
    expect(res.annualToUse).toBe(0);
  });

  test('calculateLeaveBreakdown: Comp Off only fails if > 2/month', () => {
    const res = calculateLeaveBreakdown(3, 5, 10, 0, true, false);
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('only use 2 comp off days per month');
  });

  test('calculateLeaveBreakdown: Annual Leave only', () => {
    const res = calculateLeaveBreakdown(11, 5, 15, 0, false, true);
    expect(res.isValid).toBe(true);
    expect(res.compOffToUse).toBe(0);
    expect(res.annualToUse).toBe(11);
  });

  test('calculateLeaveBreakdown: Both selected auto-adjusts (2 Comp Off + 9 Annual for 11 days)', () => {
    const res = calculateLeaveBreakdown(11, 5, 15, 0, true, true);
    expect(res.isValid).toBe(true);
    expect(res.compOffToUse).toBe(2);
    expect(res.annualToUse).toBe(9);
  });

  test('calculateLeaveBreakdown: Both selected respects already-used Comp Off in month', () => {
    const res = calculateLeaveBreakdown(5, 4, 10, 1, true, true);
    expect(res.isValid).toBe(true);
    expect(res.compOffToUse).toBe(1);
    expect(res.annualToUse).toBe(4);
  });

  test('calculateLeaveBreakdown: Both selected falls back to all Annual if 2 Comp Off already used', () => {
    const res = calculateLeaveBreakdown(5, 4, 10, 2, true, true);
    expect(res.isValid).toBe(true);
    expect(res.compOffToUse).toBe(0);
    expect(res.annualToUse).toBe(5);
  });

  test('calculateLeaveBreakdown: Both selected rejects if combined balance is insufficient', () => {
    const res = calculateLeaveBreakdown(11, 5, 8, 0, true, true);
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('Insufficient leave balance');
  });
});
