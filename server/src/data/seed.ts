import bcrypt from 'bcryptjs';
import { BookingStatus, Role } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma, ensureDbConstraints } from '../config/db.js';

export async function seedDatabase() {
  console.log('Seeding database with live demo data...');
  await ensureDbConstraints();

  const passwordHash = await bcrypt.hash('Password123!', 10);

  // 1. Admin
  const admin = await prisma.user.upsert({
    where: { email: 'admin@appointflow.local' },
    update: {},
    create: {
      email: 'admin@appointflow.local',
      passwordHash,
      name: 'Platform Admin',
      role: Role.ADMIN,
      timezone: 'UTC',
    },
  });

  // 2. Customers
  const customer1 = await prisma.user.upsert({
    where: { email: 'customer@appointflow.local' },
    update: { name: 'Ali Raza', timezone: 'Asia/Karachi' },
    create: {
      email: 'customer@appointflow.local',
      passwordHash,
      name: 'Ali Raza',
      role: Role.CUSTOMER,
      timezone: 'Asia/Karachi',
    },
  });

  const customer2 = await prisma.user.upsert({
    where: { email: 'maya@appointflow.local' },
    update: { name: 'Ayesha Khan', timezone: 'Asia/Karachi' },
    create: {
      email: 'maya@appointflow.local',
      passwordHash,
      name: 'Ayesha Khan',
      role: Role.CUSTOMER,
      timezone: 'Asia/Karachi',
    },
  });

  // 3. Providers (4 categories with simple names & PKR pricing)
  const providersData = [
    {
      email: 'clinic@appointflow.local',
      name: 'Dr. Ahmed Khan',
      timezone: 'Asia/Karachi',
      businessName: 'City Care Clinic',
      category: 'Clinic',
      bio: 'General health checkups, fever & flu consultation, and routine family medical care.',
      location: 'Gulberg III, Lahore',
      photoUrl:
        'https://images.unsplash.com/photo-1629909613654-28e377c37b09?auto=format&fit=crop&w=900&q=80',
      minNoticeHours: 2,
      maxAdvanceDays: 60,
      cancellationCutoffHours: 24,
      services: [
        {
          name: 'General Health Consultation',
          description: '30-minute doctor consultation and basic health check.',
          durationMinutes: 30,
          bufferMinutes: 10,
          price: 3000,
        },
        {
          name: 'Annual Physical & Lab Panel',
          description: '60-minute complete physical exam and lab test review.',
          durationMinutes: 60,
          bufferMinutes: 15,
          price: 22000,
        },
      ],
    },
    {
      email: 'salon@appointflow.local',
      name: 'Usman Tariq',
      timezone: 'Asia/Karachi',
      businessName: 'Classic Hair & Grooming Salon',
      category: 'Salon',
      bio: 'Clean haircuts, styling, and relaxing scalp treatments.',
      location: 'Clifton Block 5, Karachi',
      photoUrl:
        'https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=900&q=80',
      minNoticeHours: 4,
      maxAdvanceDays: 45,
      cancellationCutoffHours: 24,
      services: [
        {
          name: 'Precision Cut & Blowout',
          description: '45-minute haircut, wash, and blow-dry.',
          durationMinutes: 45,
          bufferMinutes: 15,
          price: 4500,
        },
        {
          name: 'Botanical Scalp Treatment',
          description: '45-minute nourishing scalp massage and steam care.',
          durationMinutes: 45,
          bufferMinutes: 10,
          price: 4000,
        },
      ],
    },
    {
      email: 'consultant@appointflow.local',
      name: 'Saad Mahmood',
      timezone: 'Asia/Karachi',
      businessName: 'Tech Career & CV Advisory',
      category: 'Consultant',
      bio: '1-on-1 career guidance, CV review, and mock interviews for students and developers.',
      location: 'F-7 Markaz, Islamabad (Online Available)',
      photoUrl:
        'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=900&q=80',
      minNoticeHours: 4,
      maxAdvanceDays: 45,
      cancellationCutoffHours: 12,
      services: [
        {
          name: 'System Design Mock Interview',
          description: '60-minute practice architecture interview with feedback.',
          durationMinutes: 60,
          bufferMinutes: 15,
          price: 10000,
        },
        {
          name: 'CV & Portfolio Review',
          description: '30-minute call to improve your resume and GitHub profile.',
          durationMinutes: 30,
          bufferMinutes: 5,
          price: 3000,
        },
      ],
    },
    {
      email: 'tutor@appointflow.local',
      name: 'Bilal Siddiqui',
      timezone: 'Asia/Karachi',
      businessName: 'Smart Study Math & Coding Tutor',
      category: 'Tutor',
      bio: 'Easy-to-follow 1-on-1 tutoring for university math, algorithms, and programming.',
      location: 'Johar Town, Lahore (Online & In-Person)',
      photoUrl:
        'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=900&q=80',
      minNoticeHours: 2,
      maxAdvanceDays: 30,
      cancellationCutoffHours: 12,
      services: [
        {
          name: 'Algorithms & Data Structures Session',
          description: '60-minute guided coding and problem-solving session.',
          durationMinutes: 60,
          bufferMinutes: 10,
          price: 3500,
        },
        {
          name: 'Calculus & Linear Algebra Intensive',
          description: '45-minute problem solving for calculus and linear algebra.',
          durationMinutes: 45,
          bufferMinutes: 10,
          price: 3000,
        },
      ],
    },
  ];

  const createdProviders: Array<{
    profileId: string;
    timezone: string;
    services: Array<{ id: string; durationMinutes: number; bufferMinutes: number; price: number }>;
  }> = [];

  for (const p of providersData) {
    const user = await prisma.user.upsert({
      where: { email: p.email },
      update: {},
      create: {
        email: p.email,
        passwordHash,
        name: p.name,
        role: Role.PROVIDER,
        timezone: p.timezone,
      },
    });

    const profile = await prisma.providerProfile.upsert({
      where: { userId: user.id },
      update: {
        isApproved: true,
        photoUrl: p.photoUrl,
        location: p.location,
        bio: p.bio,
      },
      create: {
        userId: user.id,
        businessName: p.businessName,
        category: p.category,
        bio: p.bio,
        location: p.location,
        photoUrl: p.photoUrl,
        isApproved: true,
        minNoticeHours: p.minNoticeHours,
        maxAdvanceDays: p.maxAdvanceDays,
        cancellationCutoffHours: p.cancellationCutoffHours,
      },
    });

    await prisma.availabilityRule.deleteMany({ where: { providerId: profile.id } });
    const rules = [1, 2, 3, 4, 5].flatMap((dayOfWeek) => [
      { providerId: profile.id, dayOfWeek, startTime: '09:00', endTime: '13:00', isBreak: false },
      { providerId: profile.id, dayOfWeek, startTime: '14:00', endTime: '18:00', isBreak: false },
    ]);
    // Saturday morning hours
    rules.push({
      providerId: profile.id,
      dayOfWeek: 6,
      startTime: '10:00',
      endTime: '14:00',
      isBreak: false,
    });
    await prisma.availabilityRule.createMany({ data: rules });

    let existingServices = await prisma.service.findMany({ where: { providerId: profile.id } });
    if (existingServices.length === 0) {
      for (const s of p.services) {
        const created = await prisma.service.create({
          data: { ...s, providerId: profile.id },
        });
        existingServices.push(created);
      }
    }

    createdProviders.push({
      profileId: profile.id,
      timezone: p.timezone,
      services: existingServices,
    });
  }

  // Seed realistic upcoming & past bookings if none exist
  const existingBookings = await prisma.booking.count();
  if (existingBookings === 0) {
    const nextWeekday = (daysAhead: number, hour: number, tz: string) => {
      let dt = DateTime.now()
        .setZone(tz)
        .plus({ days: daysAhead })
        .set({ hour, minute: 0, second: 0, millisecond: 0 });
      while (dt.weekday > 5) {
        dt = dt.plus({ days: daysAhead >= 0 ? 1 : -1 });
      }
      return dt.toUTC();
    };

    const samples = [
      {
        provider: createdProviders[0],
        serviceIdx: 0,
        customer: customer1,
        startUtc: nextWeekday(0, 15, createdProviders[0].timezone),
        status: BookingStatus.CONFIRMED,
        notes: 'Annual checkup & blood pressure follow-up',
      },
      {
        provider: createdProviders[0],
        serviceIdx: 1,
        customer: customer2,
        startUtc: nextWeekday(2, 10, createdProviders[0].timezone),
        status: BookingStatus.PENDING,
        notes: 'First-time preventive screening',
      },
      {
        provider: createdProviders[1],
        serviceIdx: 0,
        customer: customer1,
        startUtc: nextWeekday(3, 14, createdProviders[1].timezone),
        status: BookingStatus.CONFIRMED,
        notes: 'Trim & styling before conference',
      },
      {
        provider: createdProviders[2],
        serviceIdx: 0,
        customer: customer1,
        startUtc: nextWeekday(4, 11, createdProviders[2].timezone),
        status: BookingStatus.PENDING,
        notes: 'Preparing for Staff Backend Engineer loop',
      },
      {
        provider: createdProviders[3],
        serviceIdx: 0,
        customer: customer2,
        startUtc: nextWeekday(1, 16, createdProviders[3].timezone),
        status: BookingStatus.CONFIRMED,
        notes: 'Dynamic programming & graph algorithms practice',
      },
      {
        provider: createdProviders[0],
        serviceIdx: 0,
        customer: customer1,
        startUtc: nextWeekday(-4, 11, createdProviders[0].timezone),
        status: BookingStatus.COMPLETED,
        notes: 'Completed consultation',
      },
      {
        provider: createdProviders[2],
        serviceIdx: 1,
        customer: customer2,
        startUtc: nextWeekday(-2, 10, createdProviders[2].timezone),
        status: BookingStatus.CANCELLED,
        notes: 'Rescheduled due to travel',
      },
    ];

    for (const s of samples) {
      const srv = s.provider.services[s.serviceIdx] || s.provider.services[0];
      const booking = await prisma.booking.create({
        data: {
          providerId: s.provider.profileId,
          serviceId: srv.id,
          customerId: s.customer.id,
          startTime: s.startUtc.toJSDate(),
          endTime: s.startUtc.plus({ minutes: srv.durationMinutes }).toJSDate(),
          bufferEndTime: s.startUtc
            .plus({ minutes: srv.durationMinutes + srv.bufferMinutes })
            .toJSDate(),
          status: s.status,
          totalPrice: srv.price,
          notes: s.notes,
        },
      });

      await prisma.bookingAuditLog.create({
        data: {
          bookingId: booking.id,
          fromState: null,
          toState: s.status,
          actorId: admin.id,
          actorRole: Role.ADMIN,
          reason: 'Initial live seed booking',
        },
      });
    }
  }

  console.log('Seed completed successfully!');
}

/**
 * Automatically seeds an empty database on first live server boot.
 */
export async function seedIfEmpty(): Promise<void> {
  const userCount = await prisma.user.count();
  if (userCount === 0) {
    console.log('Empty database detected on startup — running automatic live seed...');
    await seedDatabase();
  }
}

// Run directly when executed via `npm run db:seed`
const isDirectExecution = process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js');
if (isDirectExecution) {
  seedDatabase()
    .catch((err) => {
      console.error('Seed error:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
