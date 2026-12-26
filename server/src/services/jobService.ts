import cron from 'node-cron';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { BookingStatus } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { sendBookingNotification } from './emailService.js';

/**
 * Deletes all temporary slot holds whose expiresAt timestamp has passed.
 */
export async function releaseExpiredHolds(): Promise<number> {
  const result = await prisma.slotHold.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  return result.count;
}

/**
 * Finds confirmed bookings within the 24h and 1h reminder windows
 * and sends idempotent reminder emails (marked in DB + NotificationLog).
 */
export async function processAppointmentReminders(): Promise<{
  sent24h: number;
  sent1h: number;
}> {
  const now = new Date();
  const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const in1Hour = new Date(now.getTime() + 60 * 60 * 1000);

  let sent24h = 0;
  let sent1h = 0;

  // 24-hour reminders (between 1h and 24h ahead, not yet sent)
  const upcoming24h = await prisma.booking.findMany({
    where: {
      status: BookingStatus.CONFIRMED,
      reminder24hSent: false,
      startTime: { gt: in1Hour, lte: in24Hours },
    },
    include: {
      customer: { select: { name: true, email: true, timezone: true } },
      provider: { select: { businessName: true } },
      service: { select: { name: true } },
    },
  });

  for (const booking of upcoming24h) {
    const localTime = DateTime.fromJSDate(booking.startTime)
      .setZone(booking.customer.timezone)
      .toFormat('fff');
    const sent = await sendBookingNotification({
      bookingId: booking.id,
      type: 'REMINDER_24H',
      recipientEmail: booking.customer.email,
      subject: `Reminder: ${booking.service.name} tomorrow`,
      html: `<p>Hi ${booking.customer.name},</p><p>This is a friendly reminder of your upcoming appointment for <strong>${booking.service.name}</strong> with <strong>${booking.provider.businessName}</strong> at <strong>${localTime}</strong>.</p>`,
    });

    await prisma.booking.update({
      where: { id: booking.id },
      data: { reminder24hSent: true },
    });
    if (sent) sent24h++;
  }

  // 1-hour reminders (between now and 1h ahead, not yet sent)
  const upcoming1h = await prisma.booking.findMany({
    where: {
      status: BookingStatus.CONFIRMED,
      reminder1hSent: false,
      startTime: { gt: now, lte: in1Hour },
    },
    include: {
      customer: { select: { name: true, email: true, timezone: true } },
      provider: { select: { businessName: true } },
      service: { select: { name: true } },
    },
  });

  for (const booking of upcoming1h) {
    const localTime = DateTime.fromJSDate(booking.startTime)
      .setZone(booking.customer.timezone)
      .toFormat('fff');
    const sent = await sendBookingNotification({
      bookingId: booking.id,
      type: 'REMINDER_1H',
      recipientEmail: booking.customer.email,
      subject: `Starting Soon: ${booking.service.name} in 1 hour`,
      html: `<p>Hi ${booking.customer.name},</p><p>Your appointment for <strong>${booking.service.name}</strong> with <strong>${booking.provider.businessName}</strong> starts soon at <strong>${localTime}</strong>.</p>`,
    });

    await prisma.booking.update({
      where: { id: booking.id },
      data: { reminder1hSent: true },
    });
    if (sent) sent1h++;
  }

  return { sent24h, sent1h };
}

/**
 * Starts background schedulers. Uses BullMQ with Redis when available,
 * and falls back to in-process node-cron if Redis is unreachable.
 */
export async function startBackgroundJobs(): Promise<void> {
  if (process.env.REDIS_URL) {
    try {
      const connection = new Redis(env.redisUrl, {
        maxRetriesPerRequest: null,
        lazyConnect: true,
        retryStrategy: () => null,
      });
      await connection.connect();

      const queue = new Queue('booking-maintenance', { connection });
      await queue.upsertJobScheduler(
        'release-holds',
        { every: 60_000 },
        { name: 'release-expired-holds' },
      );
      await queue.upsertJobScheduler(
        'send-reminders',
        { every: 5 * 60_000 },
        { name: 'process-reminders' },
      );

      new Worker(
        'booking-maintenance',
        async (job) => {
          if (job.name === 'release-expired-holds') {
            await releaseExpiredHolds();
          } else if (job.name === 'process-reminders') {
            await processAppointmentReminders();
          }
        },
        { connection },
      );

      console.log('Background jobs started via BullMQ (Redis)');
      return;
    } catch {
      console.warn('Redis unavailable; falling back to node-cron background scheduler');
    }
  }

  // Fallback cron scheduler (runs every minute for hold expiry and every 5 minutes for reminders)
  cron.schedule('* * * * *', () => {
    releaseExpiredHolds().catch((err) => console.error('Hold expiry job error:', err));
  });
  cron.schedule('*/5 * * * *', () => {
    processAppointmentReminders().catch((err) => console.error('Reminder job error:', err));
  });
  console.log('Background jobs started via node-cron');
}
