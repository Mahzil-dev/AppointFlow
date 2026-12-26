import { describe, it, expect } from 'vitest';
import { BookingStatus, Role } from '@prisma/client';
import { isWithinCutoffWindow, validateStateTransition } from '../src/services/bookingService.js';

describe('Booking Lifecycle State Machine & Policies', () => {
  it('allows valid state transitions for Provider and Admin', () => {
    expect(validateStateTransition(BookingStatus.PENDING, BookingStatus.CONFIRMED, Role.PROVIDER).valid).toBe(true);
    expect(validateStateTransition(BookingStatus.PENDING, BookingStatus.CANCELLED, Role.PROVIDER).valid).toBe(true);
    expect(validateStateTransition(BookingStatus.CONFIRMED, BookingStatus.COMPLETED, Role.PROVIDER).valid).toBe(true);
    expect(validateStateTransition(BookingStatus.CONFIRMED, BookingStatus.NO_SHOW, Role.PROVIDER).valid).toBe(true);
    expect(validateStateTransition(BookingStatus.CONFIRMED, BookingStatus.CANCELLED, Role.CUSTOMER).valid).toBe(true);
  });

  it('rejects invalid terminal transitions and unauthorized customer transitions', () => {
    expect(validateStateTransition(BookingStatus.COMPLETED, BookingStatus.CANCELLED, Role.PROVIDER).valid).toBe(false);
    expect(validateStateTransition(BookingStatus.CANCELLED, BookingStatus.CONFIRMED, Role.ADMIN).valid).toBe(false);
    expect(validateStateTransition(BookingStatus.NO_SHOW, BookingStatus.COMPLETED, Role.PROVIDER).valid).toBe(false);
    expect(validateStateTransition(BookingStatus.PENDING, BookingStatus.CONFIRMED, Role.CUSTOMER).valid).toBe(false);
  });

  it('enforces cancellation/reschedule cutoff window', () => {
    const now = new Date('2026-06-08T10:00:00.000Z');
    const in30Hours = new Date('2026-06-09T16:00:00.000Z');
    const in10Hours = new Date('2026-06-08T20:00:00.000Z');

    expect(isWithinCutoffWindow(in30Hours, 24, now)).toBe(true);
    expect(isWithinCutoffWindow(in10Hours, 24, now)).toBe(false);
  });
});
