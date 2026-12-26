import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';
import { computeSlotsForRange, validateDayTimeRanges } from '../src/services/slotService.js';

describe('Slot Generation & Availability Validation', () => {
  it('rejects overlapping availability ranges and invalid start >= end ranges', () => {
    expect(
      validateDayTimeRanges([
        { startTime: '09:00', endTime: '13:00' },
        { startTime: '12:30', endTime: '17:00' },
      ]),
    ).toEqual({ valid: false, error: 'Overlapping availability time ranges detected' });

    expect(validateDayTimeRanges([{ startTime: '14:00', endTime: '14:00' }])).toEqual({
      valid: false,
      error: 'Start time must be strictly before end time',
    });

    expect(
      validateDayTimeRanges([
        { startTime: '09:00', endTime: '13:00' },
        { startTime: '14:00', endTime: '18:00' },
        { startTime: '10:30', endTime: '11:00', isBreak: true },
      ]),
    ).toEqual({ valid: true });
  });

  it('accounts for service duration, buffer time, breaks, and existing bookings', () => {
    // Monday 2026-06-08 in UTC
    const now = new Date('2026-06-08T06:00:00.000Z');
    const slots = computeSlotsForRange({
      startDate: '2026-06-08',
      endDate: '2026-06-08',
      providerTimezone: 'UTC',
      customerTimezone: 'UTC',
      durationMinutes: 30,
      bufferMinutes: 15, // total block = 45 min
      minNoticeHours: 1,
      maxAdvanceDays: 30,
      rules: [
        { dayOfWeek: 1, startTime: '09:00', endTime: '12:00', isBreak: false },
        { dayOfWeek: 1, startTime: '10:30', endTime: '11:00', isBreak: true },
      ],
      exceptions: [],
      busyIntervals: [
        {
          startTime: new Date('2026-06-08T09:00:00.000Z'),
          bufferEndTime: new Date('2026-06-08T09:45:00.000Z'),
        },
      ],
      now,
    });

    // 09:00-09:45 is booked; 09:45-10:30 is open; 10:30-11:00 is break; 11:00-11:45 is open
    const availableTimes = slots.filter((s) => s.available).map((s) => s.customerStartTime);
    expect(availableTimes).toEqual(['09:45', '11:00']);
    const unavailableTimes = slots.filter((s) => !s.available).map((s) => s.customerStartTime);
    expect(unavailableTimes).toEqual(['09:00']);
  });

  it('respects holidays (unavailable exceptions) and custom-hour exceptions', () => {
    const now = new Date('2026-06-07T00:00:00.000Z');
    const slots = computeSlotsForRange({
      startDate: '2026-06-08',
      endDate: '2026-06-09',
      providerTimezone: 'UTC',
      customerTimezone: 'UTC',
      durationMinutes: 60,
      bufferMinutes: 0,
      minNoticeHours: 1,
      maxAdvanceDays: 30,
      rules: [
        { dayOfWeek: 1, startTime: '09:00', endTime: '12:00', isBreak: false },
        { dayOfWeek: 2, startTime: '09:00', endTime: '12:00', isBreak: false },
      ],
      exceptions: [
        { date: '2026-06-08', isAvailable: false }, // Monday holiday
        { date: '2026-06-09', isAvailable: true, startTime: '14:00', endTime: '16:00' }, // Tuesday custom
      ],
      busyIntervals: [],
      now,
    });

    expect(slots.filter((s) => s.customerLocalDate === '2026-06-08')).toHaveLength(0);
    expect(slots.map((s) => `${s.customerLocalDate} ${s.customerStartTime}`)).toEqual([
      '2026-06-09 14:00',
      '2026-06-09 15:00',
    ]);
  });

  it('handles Daylight Saving Time (DST) transitions accurately across timezones', () => {
    // 2026-03-08 is US Spring Forward (America/New_York shifts from EST -05:00 to EDT -04:00 at 02:00)
    const now = new Date('2026-03-07T12:00:00.000Z');
    const slots = computeSlotsForRange({
      startDate: '2026-03-08',
      endDate: '2026-03-08',
      providerTimezone: 'America/New_York',
      customerTimezone: 'UTC',
      durationMinutes: 60,
      bufferMinutes: 0,
      minNoticeHours: 1,
      maxAdvanceDays: 30,
      rules: [{ dayOfWeek: 0, startTime: '09:00', endTime: '11:00', isBreak: false }],
      exceptions: [],
      busyIntervals: [],
      now,
    });

    // After spring-forward, 09:00 EDT = 13:00 UTC, 10:00 EDT = 14:00 UTC
    expect(slots.map((s) => DateTime.fromISO(s.startTimeUtc, { zone: 'utc' }).toFormat('HH:mm'))).toEqual([
      '13:00',
      '14:00',
    ]);
  });
});
