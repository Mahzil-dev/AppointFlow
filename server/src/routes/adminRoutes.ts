import { Router } from 'express';
import { BookingStatus, Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { authenticate, authorizeRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

const router = Router();

router.use(authenticate, authorizeRoles(Role.ADMIN));

/**
 * @openapi
 * /admin/stats:
 *   get:
 *     summary: Get platform-wide statistics for Admin dashboard
 *     tags: [Admin]
 */
router.get('/stats', async (_req, res, next) => {
  try {
    const [
      totalUsers,
      totalProviders,
      pendingProviders,
      totalBookings,
      confirmedBookings,
      cancelledBookings,
      completedBookings,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.providerProfile.count(),
      prisma.providerProfile.count({ where: { isApproved: false } }),
      prisma.booking.count(),
      prisma.booking.count({ where: { status: BookingStatus.CONFIRMED } }),
      prisma.booking.count({ where: { status: BookingStatus.CANCELLED } }),
      prisma.booking.count({ where: { status: BookingStatus.COMPLETED } }),
    ]);

    res.json({
      stats: {
        totalUsers,
        totalProviders,
        pendingProviders,
        totalBookings,
        confirmedBookings,
        cancelledBookings,
        completedBookings,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /admin/users:
 *   get:
 *     summary: List all users and their provider profile status
 *     tags: [Admin]
 */
router.get('/users', async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        timezone: true,
        createdAt: true,
        providerProfile: {
          select: {
            id: true,
            businessName: true,
            category: true,
            location: true,
            isApproved: true,
          },
        },
      },
    });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /admin/providers/{providerId}/approve:
 *   patch:
 *     summary: Approve or unapprove a provider account
 *     tags: [Admin]
 */
router.patch('/providers/:providerId/approve', async (req, res, next) => {
  try {
    const { isApproved } = z.object({ isApproved: z.boolean() }).parse(req.body);
    const provider = await prisma.providerProfile.findUnique({
      where: { id: String(req.params.providerId) },
    });
    if (!provider) {
      throw new AppError(404, 'Provider profile not found');
    }

    const updated = await prisma.providerProfile.update({
      where: { id: String(req.params.providerId) },
      data: { isApproved },
    });
    res.json({ provider: updated });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /admin/bookings:
 *   get:
 *     summary: View all platform bookings
 *     tags: [Admin]
 */
router.get('/bookings', async (req, res, next) => {
  try {
    const status = req.query.status as BookingStatus | undefined;
    const bookings = await prisma.booking.findMany({
      where: status ? { status } : undefined,
      orderBy: { startTime: 'desc' },
      take: 100,
      include: {
        customer: { select: { id: true, name: true, email: true } },
        provider: { select: { id: true, businessName: true, category: true } },
        service: { select: { id: true, name: true, durationMinutes: true, price: true } },
      },
    });
    res.json({ bookings });
  } catch (err) {
    next(err);
  }
});

export default router;
