import { Router } from 'express';
import { BookingStatus, Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { authenticate, authorizeRoles, AuthRequest } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  createBooking,
  createSlotHold,
  rescheduleBooking,
  transitionBookingStatus,
} from '../services/bookingService.js';
import { buildGoogleCalendarUrl, generateIcsContent } from '../services/calendarService.js';

const router = Router();

const holdSchema = z.object({
  providerId: z.string().uuid(),
  serviceId: z.string().uuid(),
  startTimeUtc: z.string(),
});

const createBookingSchema = z.object({
  providerId: z.string().uuid(),
  serviceId: z.string().uuid(),
  startTimeUtc: z.string(),
  holdId: z.string().uuid().optional(),
  notes: z.string().max(500).optional(),
});

const statusSchema = z.object({
  status: z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']),
  reason: z.string().max(300).optional(),
});

const rescheduleSchema = z.object({
  newStartTimeUtc: z.string(),
});

/**
 * @openapi
 * /bookings/holds:
 *   post:
 *     summary: Place a temporary 5-minute hold on an available slot
 *     tags: [Bookings]
 */
router.post('/holds', authenticate, authorizeRoles(Role.CUSTOMER), async (req: AuthRequest, res, next) => {
  try {
    const data = holdSchema.parse(req.body);
    const hold = await createSlotHold({
      providerId: data.providerId,
      serviceId: data.serviceId,
      customerId: req.user!.id,
      startTimeIso: data.startTimeUtc,
    });
    res.status(201).json({ hold });
  } catch (err) {
    next(err);
  }
});

router.delete(
  '/holds/:holdId',
  authenticate,
  authorizeRoles(Role.CUSTOMER),
  async (req: AuthRequest, res, next) => {
    try {
      await prisma.slotHold.deleteMany({
        where: { id: String(req.params.holdId), customerId: req.user!.id },
      });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

/**
 * @openapi
 * /bookings:
 *   post:
 *     summary: Confirm and create a booking (concurrency-safe)
 *     tags: [Bookings]
 */
router.post('/', authenticate, authorizeRoles(Role.CUSTOMER), async (req: AuthRequest, res, next) => {
  try {
    const data = createBookingSchema.parse(req.body);
    const booking = await createBooking({
      providerId: data.providerId,
      serviceId: data.serviceId,
      customerId: req.user!.id,
      startTimeIso: data.startTimeUtc,
      holdId: data.holdId,
      notes: data.notes,
    });
    res.status(201).json({ booking });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /bookings/my:
 *   get:
 *     summary: List current customer's bookings
 *     tags: [Bookings]
 */
router.get('/my', authenticate, authorizeRoles(Role.CUSTOMER), async (req: AuthRequest, res, next) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { customerId: req.user!.id },
      orderBy: { startTime: 'desc' },
      include: {
        provider: {
          select: {
            id: true,
            businessName: true,
            category: true,
            location: true,
            cancellationCutoffHours: true,
            user: { select: { name: true, timezone: true } },
          },
        },
        service: true,
        auditLogs: { orderBy: { createdAt: 'desc' } },
      },
    });
    res.json({ bookings });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /bookings/{id}:
 *   get:
 *     summary: Get booking details and audit log
 *     tags: [Bookings]
 */
router.get('/:id', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: {
        provider: {
          include: { user: { select: { id: true, name: true, email: true, timezone: true } } },
        },
        service: true,
        customer: { select: { id: true, name: true, email: true, timezone: true } },
        auditLogs: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!booking) throw new AppError(404, 'Booking not found');

    const isOwner =
      booking.customerId === req.user!.id ||
      booking.provider.userId === req.user!.id ||
      req.user!.role === Role.ADMIN;
    if (!isOwner) throw new AppError(403, 'Access denied');

    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /bookings/{id}/status:
 *   patch:
 *     summary: Transition booking status (confirm, cancel, complete, no-show)
 *     tags: [Bookings]
 */
router.patch('/:id/status', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const data = statusSchema.parse(req.body);
    const booking = await transitionBookingStatus({
      bookingId: String(req.params.id),
      toState: data.status as BookingStatus,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      reason: data.reason,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /bookings/{id}/reschedule:
 *   post:
 *     summary: Atomically reschedule a booking to a new time slot
 *     tags: [Bookings]
 */
router.post('/:id/reschedule', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const data = rescheduleSchema.parse(req.body);
    const booking = await rescheduleBooking({
      bookingId: String(req.params.id),
      newStartTimeIso: data.newStartTimeUtc,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /bookings/{id}/ics:
 *   get:
 *     summary: Download an .ics calendar file for a booking
 *     tags: [Bookings]
 */
router.get('/:id/ics', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: {
        provider: { include: { user: { select: { name: true, email: true } } } },
        service: true,
        customer: { select: { name: true, email: true } },
      },
    });
    if (!booking) throw new AppError(404, 'Booking not found');

    const isOwner =
      booking.customerId === req.user!.id ||
      booking.provider.userId === req.user!.id ||
      req.user!.role === Role.ADMIN;
    if (!isOwner) throw new AppError(403, 'Access denied');

    const ics = generateIcsContent({
      bookingId: booking.id,
      title: `${booking.service.name} — ${booking.provider.businessName}`,
      description: booking.service.description || 'Booked via AppointFlow',
      location: booking.provider.location || 'Online / Provider Location',
      startTime: booking.startTime,
      endTime: booking.endTime,
      organizerName: booking.provider.businessName,
      organizerEmail: booking.provider.user.email,
      attendeeName: booking.customer.name,
      attendeeEmail: booking.customer.email,
    });

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="appointment-${booking.id}.ics"`);
    res.send(ics);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /bookings/{id}/google-calendar:
 *   get:
 *     summary: Get an Add to Google Calendar URL for a booking
 *     tags: [Bookings]
 */
router.get('/:id/google-calendar', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: {
        provider: true,
        service: true,
      },
    });
    if (!booking) throw new AppError(404, 'Booking not found');

    const url = buildGoogleCalendarUrl({
      title: `${booking.service.name} — ${booking.provider.businessName}`,
      description: booking.service.description || 'Booked via AppointFlow',
      location: booking.provider.location || 'Online / Provider Location',
      startTime: booking.startTime,
      endTime: booking.endTime,
    });
    res.json({ url });
  } catch (err) {
    next(err);
  }
});

export default router;
