import { Router } from 'express';
import { BookingStatus, Role } from '@prisma/client';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { authenticate, authorizeRoles, AuthRequest } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { computeSlotsForRange, validateDayTimeRanges } from '../services/slotService.js';

const router = Router();

const profileUpdateSchema = z.object({
  businessName: z.string().min(2).max(120),
  category: z.string().min(2).max(60),
  bio: z.string().max(1000).default(''),
  location: z.string().max(200).default(''),
  photoUrl: z.string().url().or(z.literal('')).nullable().optional(),
  minNoticeHours: z.number().int().min(0).max(168).default(2),
  maxAdvanceDays: z.number().int().min(1).max(365).default(60),
  cancellationCutoffHours: z.number().int().min(0).max(168).default(24),
});

const serviceSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(500).default(''),
  durationMinutes: z.number().int().min(5).max(480),
  bufferMinutes: z.number().int().min(0).max(120).default(0),
  price: z.number().min(0),
  isActive: z.boolean().default(true),
});

const rulesUpdateSchema = z.object({
  rules: z.array(
    z.object({
      dayOfWeek: z.number().int().min(0).max(6),
      startTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
      endTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
      isBreak: z.boolean().default(false),
    }),
  ),
});

const exceptionSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isAvailable: z.boolean().default(false),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
    .nullable()
    .optional(),
  endTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
    .nullable()
    .optional(),
  reason: z.string().max(200).optional(),
});

async function getProviderProfileForUser(userId: string) {
  const profile = await prisma.providerProfile.findUnique({ where: { userId } });
  if (!profile) {
    throw new AppError(404, 'Provider profile not found');
  }
  return profile;
}

// ==========================================
// Provider Self-Management Routes (/me/*)
// ==========================================

/**
 * @openapi
 * /providers/me/profile:
 *   get:
 *     summary: Get the authenticated provider's profile and services
 *     tags: [Providers]
 */
router.get('/me/profile', authenticate, authorizeRoles(Role.PROVIDER), async (req: AuthRequest, res, next) => {
  try {
    const profile = await prisma.providerProfile.findUnique({
      where: { userId: req.user!.id },
      include: {
        services: { orderBy: { createdAt: 'asc' } },
        user: { select: { timezone: true, email: true, name: true } },
      },
    });
    if (!profile) throw new AppError(404, 'Provider profile not found');
    res.json({ provider: profile });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /providers/me/profile:
 *   put:
 *     summary: Update the authenticated provider's profile and booking policies
 *     tags: [Providers]
 */
router.put('/me/profile', authenticate, authorizeRoles(Role.PROVIDER), async (req: AuthRequest, res, next) => {
  try {
    const data = profileUpdateSchema.parse(req.body);
    const updated = await prisma.providerProfile.update({
      where: { userId: req.user!.id },
      data: {
        businessName: data.businessName,
        category: data.category,
        bio: data.bio,
        location: data.location,
        photoUrl: data.photoUrl || null,
        minNoticeHours: data.minNoticeHours,
        maxAdvanceDays: data.maxAdvanceDays,
        cancellationCutoffHours: data.cancellationCutoffHours,
      },
    });
    res.json({ provider: updated });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /providers/me/services:
 *   post:
 *     summary: Create a new service for the authenticated provider
 *     tags: [Providers]
 */
router.post('/me/services', authenticate, authorizeRoles(Role.PROVIDER), async (req: AuthRequest, res, next) => {
  try {
    const data = serviceSchema.parse(req.body);
    const profile = await getProviderProfileForUser(req.user!.id);
    const service = await prisma.service.create({
      data: { ...data, providerId: profile.id },
    });
    res.status(201).json({ service });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/me/services/:serviceId',
  authenticate,
  authorizeRoles(Role.PROVIDER),
  async (req: AuthRequest, res, next) => {
    try {
      const data = serviceSchema.parse(req.body);
      const profile = await getProviderProfileForUser(req.user!.id);
      const existing = await prisma.service.findFirst({
        where: { id: String(req.params.serviceId), providerId: profile.id },
      });
      if (!existing) {
        throw new AppError(404, 'Service not found or does not belong to your account');
      }
      const service = await prisma.service.update({
        where: { id: existing.id },
        data,
      });
      res.json({ service });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/me/services/:serviceId',
  authenticate,
  authorizeRoles(Role.PROVIDER),
  async (req: AuthRequest, res, next) => {
    try {
      const profile = await getProviderProfileForUser(req.user!.id);
      const existing = await prisma.service.findFirst({
        where: { id: String(req.params.serviceId), providerId: profile.id },
      });
      if (!existing) {
        throw new AppError(404, 'Service not found or does not belong to your account');
      }
      await prisma.service.delete({ where: { id: existing.id } });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

/**
 * @openapi
 * /providers/me/availability:
 *   get:
 *     summary: Get provider weekly availability rules and date exceptions
 *     tags: [Providers]
 */
router.get(
  '/me/availability',
  authenticate,
  authorizeRoles(Role.PROVIDER),
  async (req: AuthRequest, res, next) => {
    try {
      const profile = await prisma.providerProfile.findUnique({
        where: { userId: req.user!.id },
        include: {
          availabilityRules: { orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] },
          availabilityExceptions: { orderBy: { date: 'asc' } },
        },
      });
      if (!profile) throw new AppError(404, 'Provider profile not found');
      res.json({ rules: profile.availabilityRules, exceptions: profile.availabilityExceptions });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * @openapi
 * /providers/me/availability/rules:
 *   put:
 *     summary: Replace weekly recurring availability rules (validates no overlaps)
 *     tags: [Providers]
 */
router.put(
  '/me/availability/rules',
  authenticate,
  authorizeRoles(Role.PROVIDER),
  async (req: AuthRequest, res, next) => {
    try {
      const { rules } = rulesUpdateSchema.parse(req.body);
      const profile = await getProviderProfileForUser(req.user!.id);

      // Group by dayOfWeek and validate time ranges on the server
      for (let day = 0; day <= 6; day++) {
        const dayRanges = rules.filter((r) => r.dayOfWeek === day);
        const validation = validateDayTimeRanges(dayRanges);
        if (!validation.valid) {
          throw new AppError(400, `Day ${day}: ${validation.error}`);
        }
      }

      const savedRules = await prisma.$transaction(async (tx) => {
        await tx.availabilityRule.deleteMany({ where: { providerId: profile.id } });
        if (rules.length > 0) {
          await tx.availabilityRule.createMany({
            data: rules.map((r) => ({ ...r, providerId: profile.id })),
          });
        }
        return tx.availabilityRule.findMany({
          where: { providerId: profile.id },
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
        });
      });

      res.json({ rules: savedRules });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/me/availability/exceptions',
  authenticate,
  authorizeRoles(Role.PROVIDER),
  async (req: AuthRequest, res, next) => {
    try {
      const data = exceptionSchema.parse(req.body);
      const profile = await getProviderProfileForUser(req.user!.id);

      if (data.isAvailable) {
        if (!data.startTime || !data.endTime) {
          throw new AppError(400, 'Custom availability exception requires startTime and endTime');
        }
        const check = validateDayTimeRanges([
          { startTime: data.startTime, endTime: data.endTime },
        ]);
        if (!check.valid) {
          throw new AppError(400, check.error!);
        }
      }

      const exception = await prisma.availabilityException.create({
        data: {
          providerId: profile.id,
          date: data.date,
          isAvailable: data.isAvailable,
          startTime: data.isAvailable ? data.startTime : null,
          endTime: data.isAvailable ? data.endTime : null,
          reason: data.reason,
        },
      });
      res.status(201).json({ exception });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/me/availability/exceptions/:exceptionId',
  authenticate,
  authorizeRoles(Role.PROVIDER),
  async (req: AuthRequest, res, next) => {
    try {
      const profile = await getProviderProfileForUser(req.user!.id);
      const existing = await prisma.availabilityException.findFirst({
        where: { id: String(req.params.exceptionId), providerId: profile.id },
      });
      if (!existing) throw new AppError(404, 'Exception not found');
      await prisma.availabilityException.delete({ where: { id: existing.id } });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

/**
 * @openapi
 * /providers/me/dashboard:
 *   get:
 *     summary: Get provider dashboard appointments and statistics
 *     tags: [Providers]
 */
router.get(
  '/me/dashboard',
  authenticate,
  authorizeRoles(Role.PROVIDER),
  async (req: AuthRequest, res, next) => {
    try {
      const profile = await prisma.providerProfile.findUnique({
        where: { userId: req.user!.id },
        include: { user: { select: { timezone: true } } },
      });
      if (!profile) throw new AppError(404, 'Provider profile not found');

      const tz = profile.user.timezone;
      const nowLocal = DateTime.now().setZone(tz);
      const todayStartUtc = nowLocal.startOf('day').toUTC().toJSDate();
      const todayEndUtc = nowLocal.endOf('day').toUTC().toJSDate();
      const weekStartUtc = nowLocal.startOf('week').toUTC().toJSDate();
      const weekEndUtc = nowLocal.endOf('week').toUTC().toJSDate();

      const bookings = await prisma.booking.findMany({
        where: { providerId: profile.id },
        orderBy: { startTime: 'asc' },
        include: {
          customer: { select: { id: true, name: true, email: true, timezone: true } },
          service: { select: { id: true, name: true, durationMinutes: true, price: true } },
          auditLogs: { orderBy: { createdAt: 'desc' }, take: 5 },
        },
      });

      const todayAppointments = bookings.filter(
        (b) => b.startTime >= todayStartUtc && b.startTime <= todayEndUtc,
      );
      const weekBookingsCount = bookings.filter(
        (b) => b.startTime >= weekStartUtc && b.startTime <= weekEndUtc,
      ).length;
      const totalCount = bookings.length;
      const cancelledCount = bookings.filter((b) => b.status === BookingStatus.CANCELLED).length;
      const cancellationRate =
        totalCount > 0 ? Math.round((cancelledCount / totalCount) * 1000) / 10 : 0;

      res.json({
        provider: profile,
        bookings,
        todayAppointments,
        stats: {
          bookingsThisWeek: weekBookingsCount,
          totalBookings: totalCount,
          cancellationRate,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ==========================================
// Public Provider Directory & Slot Endpoints
// ==========================================

/**
 * @openapi
 * /providers:
 *   get:
 *     summary: List approved providers with optional search and category filters
 *     tags: [Providers]
 */
router.get('/', async (req, res, next) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const category = (req.query.category as string | undefined)?.trim();

    const providers = await prisma.providerProfile.findMany({
      where: {
        isApproved: true,
        ...(category && category !== 'All' ? { category } : {}),
        ...(search
          ? {
              OR: [
                { businessName: { contains: search, mode: 'insensitive' } },
                { bio: { contains: search, mode: 'insensitive' } },
                { location: { contains: search, mode: 'insensitive' } },
                { category: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { businessName: 'asc' },
      include: {
        user: { select: { name: true, timezone: true } },
        services: {
          where: { isActive: true },
          orderBy: { price: 'asc' },
        },
      },
    });

    res.json({ providers });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /providers/{id}:
 *   get:
 *     summary: Get approved provider profile and active services
 *     tags: [Providers]
 */
router.get('/:id', async (req, res, next) => {
  try {
    const provider = await prisma.providerProfile.findFirst({
      where: { id: String(req.params.id), isApproved: true },
      include: {
        user: { select: { name: true, timezone: true } },
        services: { where: { isActive: true }, orderBy: { price: 'asc' } },
      },
    });
    if (!provider) {
      throw new AppError(404, 'Provider not found');
    }
    res.json({ provider });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /providers/{id}/slots:
 *   get:
 *     summary: Compute available booking slots for a service and date range (UTC -> customer timezone)
 *     tags: [Providers]
 */
router.get('/:id/slots', async (req, res, next) => {
  try {
    const querySchema = z.object({
      serviceId: z.string().uuid(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      timezone: z.string().default('UTC'),
    });

    const { serviceId, startDate, endDate, timezone } = querySchema.parse(req.query);

    // Single batched query for provider, rules, exceptions, and service (no N+1)
    const provider = await prisma.providerProfile.findFirst({
      where: { id: String(req.params.id), isApproved: true },
      include: {
        user: { select: { timezone: true } },
        availabilityRules: true,
        availabilityExceptions: true,
        services: { where: { id: serviceId, isActive: true } },
      },
    });

    if (!provider || provider.services.length === 0) {
      throw new AppError(404, 'Provider or active service not found');
    }

    const service = provider.services[0];
    const windowStartUtc = DateTime.fromISO(startDate, { zone: timezone })
      .minus({ days: 1 })
      .toUTC()
      .toJSDate();
    const windowEndUtc = DateTime.fromISO(endDate, { zone: timezone })
      .plus({ days: 2 })
      .toUTC()
      .toJSDate();

    // Fetch active bookings and non-expired holds
    const now = new Date();
    const bookings = await prisma.booking.findMany({
      where: {
        providerId: provider.id,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startTime: { lt: windowEndUtc },
        bufferEndTime: { gt: windowStartUtc },
      },
      select: { startTime: true, bufferEndTime: true },
    });
    const holds = await prisma.slotHold.findMany({
      where: {
        providerId: provider.id,
        expiresAt: { gt: now },
        startTime: { lt: windowEndUtc },
        bufferEndTime: { gt: windowStartUtc },
      },
      select: { startTime: true, bufferEndTime: true },
    });

    const slots = computeSlotsForRange({
      startDate,
      endDate,
      providerTimezone: provider.user.timezone,
      customerTimezone: timezone,
      durationMinutes: service.durationMinutes,
      bufferMinutes: service.bufferMinutes,
      minNoticeHours: provider.minNoticeHours,
      maxAdvanceDays: provider.maxAdvanceDays,
      rules: provider.availabilityRules,
      exceptions: provider.availabilityExceptions,
      busyIntervals: [...bookings, ...holds],
      now,
    });

    res.json({
      providerTimezone: provider.user.timezone,
      customerTimezone: timezone,
      service,
      slots,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
