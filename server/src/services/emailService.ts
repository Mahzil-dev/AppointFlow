import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { prisma } from '../config/db.js';

let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter {
  if (transporter) return transporter;

  if (env.smtpHost && env.smtpUser && env.smtpPass) {
    transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });
  } else {
    // Development fallback: JSON transport logs email payloads cleanly without failing
    transporter = nodemailer.createTransport({
      jsonTransport: true,
    });
  }

  return transporter;
}

export async function sendEmail(options: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<void> {
  const mailer = getTransporter();
  const info = await mailer.sendMail({
    from: env.smtpFrom,
    to: options.to,
    subject: options.subject,
    html: options.html,
    text: options.text,
  });

  if (!env.smtpHost || !env.smtpUser) {
    console.log(`[Email Dev Preview] To: ${options.to} | Subject: ${options.subject}`);
    if (process.env.DEBUG_EMAIL === 'true') {
      console.log(info.message);
    }
  }
}

/**
 * Sends a booking notification email and records it in NotificationLog
 * to guarantee idempotency (no duplicate reminders or confirmations).
 */
export async function sendBookingNotification(params: {
  bookingId: string;
  type: 'CONFIRMATION' | 'CANCELLATION' | 'RESCHEDULE' | 'REMINDER_24H' | 'REMINDER_1H';
  recipientEmail: string;
  subject: string;
  html: string;
}): Promise<boolean> {
  // For reminders and confirmations, enforce uniqueness per (bookingId, type)
  if (params.type !== 'RESCHEDULE') {
    const existing = await prisma.notificationLog.findUnique({
      where: {
        bookingId_type: {
          bookingId: params.bookingId,
          type: params.type,
        },
      },
    });
    if (existing) {
      return false;
    }
  }

  await sendEmail({
    to: params.recipientEmail,
    subject: params.subject,
    html: params.html,
  });

  await prisma.notificationLog.upsert({
    where: {
      bookingId_type: {
        bookingId: params.bookingId,
        type: params.type,
      },
    },
    update: { sentAt: new Date(), recipientEmail: params.recipientEmail },
    create: {
      bookingId: params.bookingId,
      type: params.type,
      recipientEmail: params.recipientEmail,
    },
  });

  return true;
}
