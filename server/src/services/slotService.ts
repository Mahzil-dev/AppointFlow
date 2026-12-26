import { DateTime, Interval } from 'luxon';

export interface AvailabilityRuleInput {
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  isBreak: boolean;
}

export interface AvailabilityExceptionInput {
  date: string; // YYYY-MM-DD in provider timezone
  isAvailable: boolean;
  startTime?: string | null;
  endTime?: string | null;
}

export interface BusyIntervalInput {
  startTime: Date;
  bufferEndTime: Date;
}

export interface SlotGenerationParams {
  startDate: string; // YYYY-MM-DD in customerTimezone (or providerTimezone)
  endDate: string; // YYYY-MM-DD
  providerTimezone: string;
  customerTimezone: string;
  durationMinutes: number;
  bufferMinutes: number;
  minNoticeHours: number;
  maxAdvanceDays: number;
  rules: AvailabilityRuleInput[];
  exceptions: AvailabilityExceptionInput[];
  busyIntervals: BusyIntervalInput[]; // Existing bookings + active holds
  now?: Date; // Injectable for deterministic unit testing
  stepMinutes?: number; // Slot step interval (defaults to duration + buffer or 30/15 min)
}

export interface GeneratedSlot {
  startTimeUtc: string;
  endTimeUtc: string;
  bufferEndTimeUtc: string;
  customerLocalDate: string;
  customerStartTime: string;
  customerEndTime: string;
  available: boolean;
  reason?: string;
}

/**
 * Parses "HH:mm" into total minutes from midnight.
 */
export function parseTimeToMinutes(timeStr: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr);
  if (!match) {
    throw new Error(`Invalid time format "${timeStr}". Expected HH:mm.`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Validates that availability rules for a single day do not have invalid or overlapping open ranges.
 */
export function validateDayTimeRanges(
  ranges: Array<{ startTime: string; endTime: string; isBreak?: boolean }>,
): { valid: boolean; error?: string } {
  const parsed = ranges.map((r) => ({
    start: parseTimeToMinutes(r.startTime),
    end: parseTimeToMinutes(r.endTime),
    isBreak: Boolean(r.isBreak),
  }));

  for (const r of parsed) {
    if (r.start >= r.end) {
      return { valid: false, error: 'Start time must be strictly before end time' };
    }
  }

  // Check overlaps among open ranges (non-breaks) and among breaks separately
  const checkGroup = (items: typeof parsed, label: string) => {
    const sorted = [...items].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].start < sorted[i - 1].end) {
        return `Overlapping ${label} time ranges detected`;
      }
    }
    return null;
  };

  const openErr = checkGroup(
    parsed.filter((r) => !r.isBreak),
    'availability',
  );
  if (openErr) return { valid: false, error: openErr };

  const breakErr = checkGroup(
    parsed.filter((r) => r.isBreak),
    'break',
  );
  if (breakErr) return { valid: false, error: breakErr };

  return { valid: true };
}

/**
 * Converts a Luxon DateTime's weekday (1=Mon..7=Sun) to JS/Prisma dayOfWeek (0=Sun..6=Sat).
 */
function luxonWeekdayToDayOfWeek(weekday: number): number {
  return weekday === 7 ? 0 : weekday;
}

/**
 * Builds a UTC Interval on a specific provider-local calendar date from HH:mm strings.
 * Handles DST spring-forward / fall-back transitions via Luxon's zone resolution.
 */
function buildLocalDateIntervalUtc(
  dateStr: string,
  startHHmm: string,
  endHHmm: string,
  timezone: string,
): Interval | null {
  const [startHour, startMinute] = startHHmm.split(':').map(Number);
  const [endHour, endMinute] = endHHmm.split(':').map(Number);

  const startLocal = DateTime.fromISO(dateStr, { zone: timezone }).set({
    hour: startHour,
    minute: startMinute,
    second: 0,
    millisecond: 0,
  });
  const endLocal = DateTime.fromISO(dateStr, { zone: timezone }).set({
    hour: endHour,
    minute: endMinute,
    second: 0,
    millisecond: 0,
  });

  if (!startLocal.isValid || !endLocal.isValid) return null;

  const startUtc = startLocal.toUTC();
  const endUtc = endLocal.toUTC();
  if (endUtc <= startUtc) return null;

  return Interval.fromDateTimes(startUtc, endUtc);
}

/**
 * Computes all bookable (and busy/unavailable) slots for a service across a date range.
 * All internal interval math runs in UTC, while provider availability rules are evaluated
 * in providerTimezone and output timestamps are formatted in customerTimezone.
 */
export function computeSlotsForRange(params: SlotGenerationParams): GeneratedSlot[] {
  const nowUtc = DateTime.fromJSDate(params.now ?? new Date(), { zone: 'utc' });
  const minBookableUtc = nowUtc.plus({ hours: params.minNoticeHours });
  const maxBookableUtc = nowUtc.plus({ days: params.maxAdvanceDays });

  // Expand search window by ±1 day in provider timezone so timezone offsets never clip edge days
  const reqStart = DateTime.fromISO(params.startDate, { zone: params.customerTimezone }).startOf('day');
  const reqEnd = DateTime.fromISO(params.endDate, { zone: params.customerTimezone }).endOf('day');

  if (!reqStart.isValid || !reqEnd.isValid || reqEnd < reqStart) {
    throw new Error('Invalid date range');
  }

  const providerDayCursorStart = reqStart.setZone(params.providerTimezone).minus({ days: 1 }).startOf('day');
  const providerDayCursorEnd = reqEnd.setZone(params.providerTimezone).plus({ days: 1 }).startOf('day');

  const exceptionMap = new Map<string, AvailabilityExceptionInput>();
  for (const ex of params.exceptions) {
    exceptionMap.set(ex.date, ex);
  }

  const busyUtcIntervals = params.busyIntervals
    .map((b) =>
      Interval.fromDateTimes(
        DateTime.fromJSDate(b.startTime, { zone: 'utc' }),
        DateTime.fromJSDate(b.bufferEndTime, { zone: 'utc' }),
      ),
    )
    .filter((iv) => iv.isValid);

  const stepMinutes = params.stepMinutes ?? params.durationMinutes + params.bufferMinutes;
  const totalBlockMinutes = params.durationMinutes + params.bufferMinutes;

  const slots: GeneratedSlot[] = [];
  let cursor = providerDayCursorStart;

  while (cursor <= providerDayCursorEnd) {
    const providerDateStr = cursor.toISODate()!;
    const dayOfWeek = luxonWeekdayToDayOfWeek(cursor.weekday);
    const exception = exceptionMap.get(providerDateStr);

    let openIntervals: Interval[] = [];
    const breakIntervals: Interval[] = [];

    if (exception) {
      if (exception.isAvailable && exception.startTime && exception.endTime) {
        const iv = buildLocalDateIntervalUtc(
          providerDateStr,
          exception.startTime,
          exception.endTime,
          params.providerTimezone,
        );
        if (iv) openIntervals.push(iv);
      }
      // If exception.isAvailable is false, openIntervals remains empty (holiday/day off)
    } else {
      const dayRules = params.rules.filter((r) => r.dayOfWeek === dayOfWeek);
      for (const rule of dayRules) {
        const iv = buildLocalDateIntervalUtc(
          providerDateStr,
          rule.startTime,
          rule.endTime,
          params.providerTimezone,
        );
        if (!iv) continue;
        if (rule.isBreak) {
          breakIntervals.push(iv);
        } else {
          openIntervals.push(iv);
        }
      }
    }

    // Subtract break intervals from open intervals
    for (const br of breakIntervals) {
      openIntervals = openIntervals.flatMap((openIv) => openIv.difference(br));
    }

    // Generate candidate slots inside each open interval
    for (const openIv of openIntervals) {
      if (!openIv.start || !openIv.end) continue;
      let slotStart = openIv.start;

      while (slotStart.plus({ minutes: totalBlockMinutes }) <= openIv.end) {
        const slotServiceEnd = slotStart.plus({ minutes: params.durationMinutes });
        const slotBufferEnd = slotStart.plus({ minutes: totalBlockMinutes });

        // Filter to requested customer date range
        const customerStart = slotStart.setZone(params.customerTimezone);
        const customerEnd = slotServiceEnd.setZone(params.customerTimezone);

        if (customerStart >= reqStart && customerStart <= reqEnd) {
          const candidateBlock = Interval.fromDateTimes(slotStart, slotBufferEnd);

          let available = true;
          let reason: string | undefined;

          if (slotStart < minBookableUtc) {
            available = false;
            reason = 'Minimum booking notice not met';
          } else if (slotStart > maxBookableUtc) {
            available = false;
            reason = 'Outside maximum advance booking window';
          } else if (busyUtcIntervals.some((busy) => busy.overlaps(candidateBlock))) {
            available = false;
            reason = 'Already booked or held';
          }

          slots.push({
            startTimeUtc: slotStart.toISO()!,
            endTimeUtc: slotServiceEnd.toISO()!,
            bufferEndTimeUtc: slotBufferEnd.toISO()!,
            customerLocalDate: customerStart.toISODate()!,
            customerStartTime: customerStart.toFormat('HH:mm'),
            customerEndTime: customerEnd.toFormat('HH:mm'),
            available,
            reason,
          });
        }

        slotStart = slotStart.plus({ minutes: stepMinutes });
      }
    }

    cursor = cursor.plus({ days: 1 });
  }

  return slots.sort((a, b) => a.startTimeUtc.localeCompare(b.startTimeUtc));
}
