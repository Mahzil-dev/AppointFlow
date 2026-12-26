import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/**
 * Ensures PostgreSQL btree_gist extension and exclusion constraints exist
 * so overlapping active bookings are rejected even at the database engine level.
 */
export async function ensureDbConstraints(): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS btree_gist;`);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap'
        ) THEN
          ALTER TABLE bookings
          ADD CONSTRAINT bookings_no_overlap
          EXCLUDE USING gist (
            provider_id WITH =,
            tstzrange(start_time, buffer_end_time, '[)') WITH &&
          )
          WHERE (status IN ('PENDING', 'CONFIRMED'));
        END IF;
      END $$;
    `);
  } catch (err) {
    // Log but don't crash if running against a restricted DB user
    console.warn('Could not apply GiST exclusion constraint:', (err as Error).message);
  }
}
