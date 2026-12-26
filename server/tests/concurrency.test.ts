import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

describe('Double-Booking Prevention Concurrency Test (20 parallel requests)', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE provider_profiles (
        id TEXT PRIMARY KEY,
        business_name TEXT NOT NULL
      );

      CREATE TABLE bookings (
        id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL REFERENCES provider_profiles(id),
        customer_id TEXT NOT NULL,
        start_time TIMESTAMPTZ NOT NULL,
        buffer_end_time TIMESTAMPTZ NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING'
      );

      -- Unique partial index as database-level safety net alongside row locking
      CREATE UNIQUE INDEX idx_bookings_unique_active_slot
      ON bookings (provider_id, start_time)
      WHERE status IN ('PENDING', 'CONFIRMED');

      INSERT INTO provider_profiles (id, business_name)
      VALUES ('prov-1', 'Wellness First Medical Clinic');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  async function attemptTransactionalBooking(customerId: string, slotStartIso: string, slotEndIso: string) {
    return db.transaction(async (tx) => {
      // Acquire row-level lock on the provider (mirrors bookingService.ts)
      await tx.query(`SELECT id FROM provider_profiles WHERE id = $1 FOR UPDATE`, ['prov-1']);

      const existing = await tx.query<{ id: string }>(
        `SELECT id FROM bookings
         WHERE provider_id = $1
           AND status IN ('PENDING', 'CONFIRMED')
           AND start_time < $3::timestamptz
           AND buffer_end_time > $2::timestamptz
         LIMIT 1`,
        ['prov-1', slotStartIso, slotEndIso],
      );

      if (existing.rows.length > 0) {
        throw new Error('SLOT_CONFLICT: This time slot was just booked by another customer.');
      }

      const bookingId = `bk-${customerId}`;
      await tx.query(
        `INSERT INTO bookings (id, provider_id, customer_id, start_time, buffer_end_time, status)
         VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, 'PENDING')`,
        [bookingId, 'prov-1', customerId, slotStartIso, slotEndIso],
      );

      return bookingId;
    });
  }

  it('guarantees exactly 1 of 20 parallel booking requests succeeds for the same slot', async () => {
    const slotStart = '2026-07-15T14:00:00.000Z';
    const slotEnd = '2026-07-15T14:40:00.000Z';

    const requests = Array.from({ length: 20 }, (_, i) =>
      attemptTransactionalBooking(`cust-${i + 1}`, slotStart, slotEnd),
    );

    const results = await Promise.allSettled(requests);

    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');

    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(19);

    for (const f of failed) {
      if (f.status === 'rejected') {
        expect(String(f.reason)).toContain('SLOT_CONFLICT');
      }
    }

    const dbCount = await db.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM bookings`);
    expect(Number(dbCount.rows[0].count)).toBe(1);
  });
});
