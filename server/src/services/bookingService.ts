import { BookingStatus, Role } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { computeSlotsForRange } from './slotService.js';
import { sendBookingNotification } from './emailService.js';

const ALLOWED_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  PENDING: [BookingStatus.CONFIRMED, BookingStatus.CANCELLED],
  CONFIRMED: [BookingStatus.CANCELLED, BookingStatus.COMPLETED, BookingStatus.NO_SHOW],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

/**
 * Pure state-machine validator for booking lifecycle transitions.
 */
export function validateStateTransition(
  fromState: BookingStatus,
  toState: BookingStatus,
  actorRole: Role,
): { valid: boolean; error?: string } {
  const allowed = ALLOWED_TRANSITIONS[fromState] ?? [];
  if (!allowed.includes(toState)) {
    return {
      valid: false,
      error: `Invalid state transition from ${fromState} to ${toState}`,
    };
  }

  // Customers may only cancel their own bookings
  if (actorRole === Role.CUSTOMER && toState !== BookingStatus.CANCELLED) {
    return {
      valid: false,
      error: `Customers are not permitted to transition a booking to ${toState}`,
    };
  }

  return { valid: true };
}

/**
 * Checks whether a customer is still within the provider's cancellation/reschedule cutoff window.
 */
export function isWithinCutoffWindow(
  bookingStartTime: Date,
  cutoffHours: number,
  now: Date = new Date(),
): boolean {
  const diffHours = (bookingStartTime.getTime() - now.getTime()) / (1000 * 60 * 60);
  return diffHours >= cutoffHours;
}

/**
 * Creates a temporary slot hold (default 5 minutes) inside a locked transaction.
 */
export async function createSlotHold(params: {
  providerId: string;
  serviceId: string;
  customerId: string;
  startTimeIso: string;
}) {
  const startTime = DateTime.fromISO(params.startTimeIso, { zone: 'utc' });
  if (!startTime.isValid) {
    throw new AppError(400, 'Invalid startTime ISO string');
  }

  return prisma.$transaction(async (tx) => {
    // Row-level lock on the provider prevents concurrent hold/booking races
    await tx.$queryRaw`SELECT id FROM provider_profiles WHERE id = ${params.providerId} FOR UPDATE`;

    const provider = await tx.providerProfile.findUnique({
      where: { id: params.providerId },
      include: {
        user: { select: { timezone: true } },
        availabilityRules: true,
        availabilityExceptions: true,
      },
    });
    if (!provider || !provider.isApproved) {
      throw new AppError(404, 'Approved provider not found');
    }

    const service = await tx.service.findFirst({
      where: { id: params.serviceId, providerId: params.providerId, isActive: true },
    });
    if (!service) {
      throw new AppError(404, 'Active service not found for this provider');
    }

    const endTime = startTime.plus({ minutes: service.durationMinutes });
    const bufferEndTime = startTime.plus({
      minutes: service.durationMinutes + service.bufferMinutes,
    });
    const now = new Date();

    // Check overlapping active bookings
    const overlappingBooking = await tx.booking.findFirst({
      where: {
        providerId: params.providerId,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startTime: { lt: bufferEndTime.toJSDate() },
        bufferEndTime: { gt: startTime.toJSDate() },
      },
    });
    if (overlappingBooking) {
      throw new AppError(409, 'This time slot is already booked', 'SLOT_CONFLICT');
    }

    // Check overlapping active holds from other customers
    const overlappingHold = await tx.slotHold.findFirst({
      where: {
        providerId: params.providerId,
        customerId: { not: params.customerId },
        expiresAt: { gt: now },
        startTime: { lt: bufferEndTime.toJSDate() },
        bufferEndTime: { gt: startTime.toJSDate() },
      },
    });
    if (overlappingHold) {
      throw new AppError(
        409,
        'This time slot is currently held by another customer',
        'SLOT_HELD',
      );
    }

    // Verify slot is actually within provider availability & notice rules
    const providerDate = startTime.setZone(provider.user.timezone).toISODate()!;
    const slots = computeSlotsForRange({
      startDate: providerDate,
      endDate: providerDate,
      providerTimezone: provider.user.timezone,
      customerTimezone: 'UTC',
      durationMinutes: service.durationMinutes,
      bufferMinutes: service.bufferMinutes,
      minNoticeHours: provider.minNoticeHours,
      maxAdvanceDays: provider.maxAdvanceDays,
      rules: provider.availabilityRules,
      exceptions: provider.availabilityExceptions,
      busyIntervals: [],
      now,
    });

    const matchingSlot = slots.find(
      (s) => Math.abs(DateTime.fromISO(s.startTimeUtc).toMillis() - startTime.toMillis()) < 1000,
    );
    if (!matchingSlot || !matchingSlot.available) {
      throw new AppError(400, matchingSlot?.reason ?? 'Requested slot is outside availability');
    }

    // Release any previous holds by this customer for this provider to keep holds clean
    await tx.slotHold.deleteMany({
      where: {
        providerId: params.providerId,
        customerId: params.customerId,
      },
    });

    const expiresAt = new Date(now.getTime() + env.holdDurationMinutes * 60 * 1000);

    return tx.slotHold.create({
      data: {
        providerId: params.providerId,
        serviceId: params.serviceId,
        customerId: params.customerId,
        startTime: startTime.toJSDate(),
        endTime: endTime.toJSDate(),
        bufferEndTime: bufferEndTime.toJSDate(),
        expiresAt,
      },
    });
  });
}

/**
 * Books a time slot atomically using a PostgreSQL row lock + exclusion constraint.
 * Guarantees at most 1 concurrent request succeeds for the same slot.
 */
export async function createBooking(params: {
  providerId: string;
  serviceId: string;
  customerId: string;
  startTimeIso: string;
  holdId?: string;
  notes?: string;
  autoConfirm?: boolean;
}) {
  const startTime = DateTime.fromISO(params.startTimeIso, { zone: 'utc' });
  if (!startTime.isValid) {
    throw new AppError(400, 'Invalid startTime ISO string');
  }

  const booking = await prisma.$transaction(async (tx) => {
    // Acquire row-level lock on provider_profiles so concurrent bookings serialize
    await tx.$queryRaw`SELECT id FROM provider_profiles WHERE id = ${params.providerId} FOR UPDATE`;

    const provider = await tx.providerProfile.findUnique({
      where: { id: params.providerId },
      include: {
        user: { select: { id: true, name: true, email: true, timezone: true } },
        availabilityRules: true,
        availabilityExceptions: true,
      },
    });
    if (!provider || !provider.isApproved) {
      throw new AppError(404, 'Approved provider not found');
    }

    const service = await tx.service.findFirst({
      where: { id: params.serviceId, providerId: params.providerId, isActive: true },
    });
    if (!service) {
      throw new AppError(404, 'Active service not found');
    }

    const endTime = startTime.plus({ minutes: service.durationMinutes });
    const bufferEndTime = startTime.plus({
      minutes: service.durationMinutes + service.bufferMinutes,
    });
    const now = new Date();

    // Check overlapping active bookings
    const overlappingBooking = await tx.booking.findFirst({
      where: {
        providerId: params.providerId,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startTime: { lt: bufferEndTime.toJSDate() },
        bufferEndTime: { gt: startTime.toJSDate() },
      },
    });

    if (overlappingBooking) {
      throw new AppError(
        409,
        'This time slot was just booked by another customer. Please select a different slot.',
        'SLOT_CONFLICT',
      );
    }

    // Check overlapping active holds belonging to other customers
    const overlappingHold = await tx.slotHold.findFirst({
      where: {
        providerId: params.providerId,
        customerId: { not: params.customerId },
        expiresAt: { gt: now },
        startTime: { lt: bufferEndTime.toJSDate() },
        bufferEndTime: { gt: startTime.toJSDate() },
      },
    });

    if (overlappingHold) {
      throw new AppError(
        409,
        'This time slot is currently held by another customer.',
        'SLOT_HELD',
      );
    }

    // Validate slot against availability rules
    const providerDate = startTime.setZone(provider.user.timezone).toISODate()!;
    const slots = computeSlotsForRange({
      startDate: providerDate,
      endDate: providerDate,
      providerTimezone: provider.user.timezone,
      customerTimezone: 'UTC',
      durationMinutes: service.durationMinutes,
      bufferMinutes: service.bufferMinutes,
      minNoticeHours: provider.minNoticeHours,
      maxAdvanceDays: provider.maxAdvanceDays,
      rules: provider.availabilityRules,
      exceptions: provider.availabilityExceptions,
      busyIntervals: [],
      now,
    });

    const matchingSlot = slots.find(
      (s) => Math.abs(DateTime.fromISO(s.startTimeUtc).toMillis() - startTime.toMillis()) < 1000,
    );
    if (!matchingSlot || !matchingSlot.available) {
      throw new AppError(400, matchingSlot?.reason ?? 'Requested slot is not available');
    }

    const initialStatus = params.autoConfirm ? BookingStatus.CONFIRMED : BookingStatus.PENDING;

    const created = await tx.booking.create({
      data: {
        providerId: params.providerId,
        serviceId: params.serviceId,
        customerId: params.customerId,
        startTime: startTime.toJSDate(),
        endTime: endTime.toJSDate(),
        bufferEndTime: bufferEndTime.toJSDate(),
        status: initialStatus,
        notes: params.notes,
        totalPrice: service.price,
      },
      include: {
        provider: { include: { user: { select: { name: true, email: true, timezone: true } } } },
        service: true,
        customer: { select: { id: true, name: true, email: true, timezone: true } },
      },
    });

    // Clear customer's holds for this provider
    await tx.slotHold.deleteMany({
      where: {
        providerId: params.providerId,
        customerId: params.customerId,
      },
    });

    await tx.bookingAuditLog.create({
      data: {
        bookingId: created.id,
        fromState: null,
        toState: initialStatus,
        actorId: params.customerId,
        actorRole: Role.CUSTOMER,
        reason: 'Booking created',
      },
    });

    return created;
  });

  // Fire confirmation notification asynchronously (non-blocking)
  if (booking.status === BookingStatus.CONFIRMED) {
    const localTime = DateTime.fromJSDate(booking.startTime)
      .setZone(booking.customer.timezone)
      .toFormat('fff');
    sendBookingNotification({
      bookingId: booking.id,
      type: 'CONFIRMATION',
      recipientEmail: booking.customer.email,
      subject: `Booking Confirmed: ${booking.service.name} with ${booking.provider.businessName}`,
      html: `<p>Hi ${booking.customer.name},</p><p>Your appointment for <strong>${booking.service.name}</strong> with <strong>${booking.provider.businessName}</strong> is confirmed for <strong>${localTime}</strong>.</p>`,
    }).catch((err) => console.error('Failed to send confirmation email:', err));
  }

  return booking;
}

/**
 * Transitions a booking through the state machine with actor & cutoff enforcement.
 */
export async function transitionBookingStatus(params: {
  bookingId: string;
  toState: BookingStatus;
  actorId: string;
  actorRole: Role;
  reason?: string;
}) {
  const updated = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: {
        provider: { include: { user: { select: { id: true, name: true, email: true } } } },
        service: true,
        customer: { select: { id: true, name: true, email: true, timezone: true } },
      },
    });

    if (!booking) {
      throw new AppError(404, 'Booking not found');
    }

    // Ownership checks
    if (params.actorRole === Role.CUSTOMER && booking.customerId !== params.actorId) {
      throw new AppError(403, 'You can only manage your own bookings');
    }
    if (params.actorRole === Role.PROVIDER && booking.provider.userId !== params.actorId) {
      throw new AppError(403, 'You can only manage bookings for your own provider profile');
    }

    const validation = validateStateTransition(booking.status, params.toState, params.actorRole);
    if (!validation.valid) {
      throw new AppError(400, validation.error!);
    }

    // Enforce cancellation cutoff for customers
    if (params.actorRole === Role.CUSTOMER && params.toState === BookingStatus.CANCELLED) {
      if (!isWithinCutoffWindow(booking.startTime, booking.provider.cancellationCutoffHours)) {
        throw new AppError(
          400,
          `Cancellations must be made at least ${booking.provider.cancellationCutoffHours} hours before the appointment`,
          'CUTOFF_PASSED',
        );
      }
    }

    const next = await tx.booking.update({
      where: { id: booking.id },
      data: { status: params.toState },
      include: {
        provider: { include: { user: { select: { name: true, email: true } } } },
        service: true,
        customer: { select: { id: true, name: true, email: true, timezone: true } },
      },
    });

    await tx.bookingAuditLog.create({
      data: {
        bookingId: booking.id,
        fromState: booking.status,
        toState: params.toState,
        actorId: params.actorId,
        actorRole: params.actorRole,
        reason: params.reason,
      },
    });

    return next;
  });

  // Send email notifications for CONFIRMED or CANCELLED
  const localTime = DateTime.fromJSDate(updated.startTime)
    .setZone(updated.customer.timezone)
    .toFormat('fff');

  if (params.toState === BookingStatus.CONFIRMED) {
    sendBookingNotification({
      bookingId: updated.id,
      type: 'CONFIRMATION',
      recipientEmail: updated.customer.email,
      subject: `Booking Confirmed: ${updated.service.name}`,
      html: `<p>Hi ${updated.customer.name},</p><p>Your booking for <strong>${updated.service.name}</strong> with <strong>${updated.provider.businessName}</strong> on <strong>${localTime}</strong> has been confirmed.</p>`,
    }).catch((err) => console.error('Confirmation email error:', err));
  } else if (params.toState === BookingStatus.CANCELLED) {
    sendBookingNotification({
      bookingId: updated.id,
      type: 'CANCELLATION',
      recipientEmail: updated.customer.email,
      subject: `Booking Cancelled: ${updated.service.name}`,
      html: `<p>Hi ${updated.customer.name},</p><p>Your booking for <strong>${updated.service.name}</strong> with <strong>${updated.provider.businessName}</strong> on <strong>${localTime}</strong> has been cancelled.</p>`,
    }).catch((err) => console.error('Cancellation email error:', err));
  }

  return updated;
}

/**
 * Atomically reschedules a booking: the customer never loses the old slot
 * unless the new slot is locked, validated, and secured in the same transaction.
 */
export async function rescheduleBooking(params: {
  bookingId: string;
  newStartTimeIso: string;
  actorId: string;
  actorRole: Role;
}) {
  const newStart = DateTime.fromISO(params.newStartTimeIso, { zone: 'utc' });
  if (!newStart.isValid) {
    throw new AppError(400, 'Invalid newStartTime ISO string');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: {
        provider: {
          include: {
            user: { select: { id: true, timezone: true } },
            availabilityRules: true,
            availabilityExceptions: true,
          },
        },
        service: true,
        customer: { select: { id: true, name: true, email: true, timezone: true } },
      },
    });

    if (!existing) {
      throw new AppError(404, 'Booking not found');
    }

    if (params.actorRole === Role.CUSTOMER && existing.customerId !== params.actorId) {
      throw new AppError(403, 'You can only reschedule your own bookings');
    }
    if (
      existing.status !== BookingStatus.PENDING &&
      existing.status !== BookingStatus.CONFIRMED
    ) {
      throw new AppError(400, `Cannot reschedule a booking in ${existing.status} state`);
    }

    if (params.actorRole === Role.CUSTOMER) {
      if (!isWithinCutoffWindow(existing.startTime, existing.provider.cancellationCutoffHours)) {
        throw new AppError(
          400,
          `Rescheduling must be done at least ${existing.provider.cancellationCutoffHours} hours before the appointment`,
          'CUTOFF_PASSED',
        );
      }
    }

    // Lock provider row
    await tx.$queryRaw`SELECT id FROM provider_profiles WHERE id = ${existing.providerId} FOR UPDATE`;

    const newEnd = newStart.plus({ minutes: existing.service.durationMinutes });
    const newBufferEnd = newStart.plus({
      minutes: existing.service.durationMinutes + existing.service.bufferMinutes,
    });
    const now = new Date();

    // Check overlapping bookings (excluding this booking itself)
    const conflictBooking = await tx.booking.findFirst({
      where: {
        id: { not: existing.id },
        providerId: existing.providerId,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startTime: { lt: newBufferEnd.toJSDate() },
        bufferEndTime: { gt: newStart.toJSDate() },
      },
    });
    if (conflictBooking) {
      throw new AppError(409, 'The new time slot is already booked', 'SLOT_CONFLICT');
    }

    // Check overlapping holds from other customers
    const conflictHold = await tx.slotHold.findFirst({
      where: {
        providerId: existing.providerId,
        customerId: { not: existing.customerId },
        expiresAt: { gt: now },
        startTime: { lt: newBufferEnd.toJSDate() },
        bufferEndTime: { gt: newStart.toJSDate() },
      },
    });
    if (conflictHold) {
      throw new AppError(409, 'The new time slot is currently held by another user', 'SLOT_HELD');
    }

    // Verify new slot falls inside provider availability
    const providerDate = newStart.setZone(existing.provider.user.timezone).toISODate()!;
    const slots = computeSlotsForRange({
      startDate: providerDate,
      endDate: providerDate,
      providerTimezone: existing.provider.user.timezone,
      customerTimezone: 'UTC',
      durationMinutes: existing.service.durationMinutes,
      bufferMinutes: existing.service.bufferMinutes,
      minNoticeHours: existing.provider.minNoticeHours,
      maxAdvanceDays: existing.provider.maxAdvanceDays,
      rules: existing.provider.availabilityRules,
      exceptions: existing.provider.availabilityExceptions,
      busyIntervals: [],
      now,
    });

    const validSlot = slots.find(
      (s) => Math.abs(DateTime.fromISO(s.startTimeUtc).toMillis() - newStart.toMillis()) < 1000,
    );
    if (!validSlot || !validSlot.available) {
      throw new AppError(400, validSlot?.reason ?? 'Requested new slot is not available');
    }

    const saved = await tx.booking.update({
      where: { id: existing.id },
      data: {
        startTime: newStart.toJSDate(),
        endTime: newEnd.toJSDate(),
        bufferEndTime: newBufferEnd.toJSDate(),
        reminder24hSent: false,
        reminder1hSent: false,
      },
      include: {
        provider: { include: { user: { select: { name: true, email: true } } } },
        service: true,
        customer: { select: { id: true, name: true, email: true, timezone: true } },
      },
    });

    await tx.bookingAuditLog.create({
      data: {
        bookingId: existing.id,
        fromState: existing.status,
        toState: existing.status,
        actorId: params.actorId,
        actorRole: params.actorRole,
        reason: `Rescheduled from ${existing.startTime.toISOString()} to ${newStart.toISO()}`,
      },
    });

    return saved;
  });

  const localTime = DateTime.fromJSDate(updated.startTime)
    .setZone(updated.customer.timezone)
    .toFormat('fff');
  sendBookingNotification({
    bookingId: updated.id,
    type: 'RESCHEDULE',
    recipientEmail: updated.customer.email,
    subject: `Booking Rescheduled: ${updated.service.name}`,
    html: `<p>Hi ${updated.customer.name},</p><p>Your booking for <strong>${updated.service.name}</strong> with <strong>${updated.provider.businessName}</strong> has been rescheduled to <strong>${localTime}</strong>.</p>`,
  }).catch((err) => console.error('Reschedule email error:', err));

  return updated;
}
