import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  SupabaseBookingRepository,
  SupabaseBusinessHoursRepository,
  SupabaseClientRepository,
  SupabaseProgramRepository,
  SupabaseTrainerRepository,
  SupabaseDataService,
  SupabaseGymSettingsRepository,
} from '@/core/services/SupabaseDataService';
import { BookingDuplicateError, BookingPlanRequiredError, BusinessHoursSaveError, GymSettingsSaveError, ProgramFreezeError, TrainerValidationError } from '@/core/types/errors';
import { DEFAULT_BUSINESS_HOURS } from '@/core/utils/businessHours';
import { BookingRow, ProgramRow, TrainerRow, TrainerScheduleRow, UserProfileRow } from '@/core/types/supabase';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Creates a Supabase query-builder mock.
 *
 * The builder is thenable so `await chain.eq(...)` resolves to `result`.
 * Individual terminal methods (.single, .upsert) can be overridden per test.
 */
function makeBuilder(result: { data: unknown; error: { message: string; code?: string } | null }) {
  const builder: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
    upsert: vi.fn().mockResolvedValue({ data: null, error: null }),
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    contains: vi.fn().mockReturnThis(),
    // Makes the chain itself awaitable (Supabase v2 PostgrestBuilder pattern)
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

function makeClient(builder: ReturnType<typeof makeBuilder>) {
  return { from: vi.fn().mockReturnValue(builder) } as unknown as SupabaseClient;
}

// ---------------------------------------------------------------------------
// Row fixtures
// ---------------------------------------------------------------------------

const bookingRow: BookingRow = {
  id: 'b1',
  client_id: 'c1',
  trainer_id: 't1',
  trainer_name: 'Diego Lamas',
  date: '2026-05-11',
  time_slot: '09:00',
  duration_minutes: 60,
  zone: 'gym',
  status: 'confirmed',
  starts_at: null,
  client_timezone: null,
  program_id: null,
  created_at: '2026-05-01T00:00:00Z',
};

const profileRow: UserProfileRow = {
  id: 'c1',
  role: 'client',
  full_name: 'María González',
  email: 'maria@example.com',
  phone: '+34 611 000 001',
  created_at: '2026-01-01T00:00:00Z',
};

const trainerRow: TrainerRow = {
  id: 't1',
  user_id: 'u1',
  name: 'Diego Lamas',
  email: 'diego@example.com',
  specialization: null,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
};

const scheduleRow: TrainerScheduleRow = {
  id: 's1',
  trainer_id: 't1',
  date: '2026-05-11',
  time_slot: '09:00',
  is_available: true,
  created_at: '2026-01-01T00:00:00Z',
};

const programRow: ProgramRow = {
  id: 'p1',
  name: 'Programa Fuerza',
  description: 'Desc',
  trainer_id: 't1',
  client_ids: ['c1'],
  start_date: '2026-01-01',
  end_date: '2026-06-30',
  total_sessions: 20,
  used_sessions: 5,
  status: 'active',
  previous_program_id: null,
  plan_type: 'custom',
  duration_months: null,
  duration_days: 181,
  freeze_days_allowed: 0,
  purchased_at: '2026-01-01',
  auto_dates: false,
  created_at: '2026-01-01T00:00:00Z',
};

// ---------------------------------------------------------------------------
// SupabaseBookingRepository
// ---------------------------------------------------------------------------

describe('SupabaseBookingRepository', () => {
  describe('getAll', () => {
    it('queries the bookings table and maps rows to domain Bookings', async () => {
      const builder = makeBuilder({ data: [bookingRow], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      const result = await repo.getAll();

      expect(client.from).toHaveBeenCalledWith('bookings');
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('b1');
      expect(result[0].clientId).toBe('c1');
      expect(result[0].time).toBe('09:00');
      expect(result[0].duration).toBe(60);
      expect(result[0].date).toBeInstanceOf(Date);
    });

    it('throws when Supabase returns an error', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'DB error' } });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      await expect(repo.getAll()).rejects.toThrow('DB error');
    });
  });

  describe('getByDate', () => {
    it('filters by formatted date string', async () => {
      const builder = makeBuilder({ data: [bookingRow], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      const date = new Date('2026-05-11');
      await repo.getByDate(date);

      expect(builder.eq).toHaveBeenCalledWith('date', '2026-05-11');
    });
  });

  describe('getById', () => {
    it('returns null when Supabase returns an error (not found)', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'not found' } });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      const result = await repo.getById('unknown');
      expect(result).toBeNull();
    });

    it('returns a mapped Booking when found', async () => {
      const builder = makeBuilder({ data: bookingRow, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      const result = await repo.getById('b1');
      expect(result?.id).toBe('b1');
    });
  });

  describe('getByTrainer', () => {
    it('filters by trainer_id', async () => {
      const builder = makeBuilder({ data: [bookingRow], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      await repo.getByTrainer('t1');

      expect(builder.eq).toHaveBeenCalledWith('trainer_id', 't1');
    });
  });

  describe('getByClient', () => {
    it('filters by client_id and maps rows to bookings', async () => {
      const builder = makeBuilder({ data: [bookingRow], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      const result = await repo.getByClient('c1');

      expect(builder.eq).toHaveBeenCalledWith('client_id', 'c1');
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('b1');
    });

    it('throws when supabase returns an error', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'boom' } });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      await expect(repo.getByClient('c1')).rejects.toThrow('boom');
    });
  });

  describe('create', () => {
    it('inserts without id, selects the created row, and returns a mapped Booking', async () => {
      const builder = makeBuilder({ data: bookingRow, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      const result = await repo.create({
        clientId: 'c1',
        trainerId: 't1',
        trainerName: 'Diego Lamas',
        date: new Date('2026-05-11'),
        time: '09:00',
        duration: 60,
        zone: 'gym',
        status: 'confirmed',
      });

      expect(client.from).toHaveBeenCalledWith('bookings');
      expect(builder.insert).toHaveBeenCalledWith(
        expect.objectContaining({ client_id: 'c1', time_slot: '09:00' }),
      );
      expect(builder.insert).toHaveBeenCalledWith(
        expect.not.objectContaining({ id: expect.anything() }),
      );
      expect(builder.select).toHaveBeenCalled();
      expect(builder.single).toHaveBeenCalled();
      expect(result.id).toBe('b1');
      expect(result.clientId).toBe('c1');
    });

    it('translates a unique violation (23505) into BookingDuplicateError', async () => {
      const builder = makeBuilder({
        data: null,
        error: { code: '23505', message: 'duplicate key value violates unique constraint "uq_bookings_client_slot_confirmed"' },
      });
      const repo = new SupabaseBookingRepository(makeClient(builder));

      await expect(
        repo.create({
          clientId: 'c1',
          trainerId: 't1',
          trainerName: 'Diego',
          date: new Date('2026-05-11'),
          time: '09:00',
          duration: 60,
          zone: 'gym',
          status: 'confirmed',
        }),
      ).rejects.toThrow(BookingDuplicateError);
    });

    it('throws when Supabase returns an error', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'insert failed' } });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      await expect(
        repo.create({
          clientId: 'c1',
          trainerId: 't1',
          trainerName: 'Diego',
          date: new Date('2026-05-11'),
          time: '09:00',
          duration: 60,
          zone: 'gym',
          status: 'confirmed',
        }),
      ).rejects.toThrow('insert failed');
    });
  });

  describe('save', () => {
    it('upserts a row built from BookingMapper', async () => {
      const builder = makeBuilder({ data: null, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      await repo.save({
        id: 'b1',
        clientId: 'c1',
        trainerId: 't1',
        trainerName: 'Diego',
        date: new Date('2026-05-11'),
        time: '09:00',
        duration: 60,
        zone: 'gym',
        status: 'confirmed',
      });

      expect(client.from).toHaveBeenCalledWith('bookings');
      expect(builder.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b1', client_id: 'c1', time_slot: '09:00' }),
      );
    });
  });

  describe('update', () => {
    it('maps partial domain fields to column names and calls update', async () => {
      const builder = makeBuilder({ data: null, error: null });
      // update() returns the builder; the final eq() resolves via the thenable
      (builder.update as ReturnType<typeof vi.fn>).mockReturnValue(builder);
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      await repo.update('b1', { status: 'cancelled', time: '10:00' });

      expect(builder.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'cancelled', time_slot: '10:00' }),
      );
      expect(builder.eq).toHaveBeenCalledWith('id', 'b1');
    });

    it('does not include undefined fields in the update payload', async () => {
      const builder = makeBuilder({ data: null, error: null });
      (builder.update as ReturnType<typeof vi.fn>).mockReturnValue(builder);
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      await repo.update('b1', { status: 'cancelled' });

      const [updateArg] = (builder.update as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(Object.keys(updateArg)).toEqual(['status']);
    });
  });

  describe('update (server fields)', () => {
    it('maps programId, startsAt and clientTimezone to their columns', async () => {
      const builder = makeBuilder({ data: null, error: null });
      (builder.update as ReturnType<typeof vi.fn>).mockReturnValue(builder);
      const repo = new SupabaseBookingRepository(makeClient(builder));

      await repo.update('b1', {
        programId: 'p1',
        startsAt: new Date('2026-05-11T14:00:00.000Z'),
        clientTimezone: 'America/Lima',
      });

      expect(builder.update).toHaveBeenCalledWith({
        program_id: 'p1',
        starts_at: '2026-05-11T14:00:00.000Z',
        client_timezone: 'America/Lima',
      });
    });
  });

  describe('cancelIfConfirmed', () => {
    it('updates only a confirmed booking and returns true when a row changed', async () => {
      const builder = makeBuilder({ data: [{ id: 'b1' }], error: null });
      (builder.update as ReturnType<typeof vi.fn>).mockReturnValue(builder);
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      const changed = await repo.cancelIfConfirmed('b1');

      expect(changed).toBe(true);
      expect(client.from).toHaveBeenCalledWith('bookings');
      expect(builder.update).toHaveBeenCalledWith({ status: 'cancelled' });
      expect(builder.eq).toHaveBeenCalledWith('id', 'b1');
      expect(builder.eq).toHaveBeenCalledWith('status', 'confirmed');
      expect(builder.select).toHaveBeenCalledWith('id');
    });

    it('returns false when no confirmed row matched (already cancelled)', async () => {
      const builder = makeBuilder({ data: [], error: null });
      (builder.update as ReturnType<typeof vi.fn>).mockReturnValue(builder);
      const repo = new SupabaseBookingRepository(makeClient(builder));

      expect(await repo.cancelIfConfirmed('b1')).toBe(false);
    });

    it('throws when the database reports an error', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'boom' } });
      (builder.update as ReturnType<typeof vi.fn>).mockReturnValue(builder);
      const repo = new SupabaseBookingRepository(makeClient(builder));

      await expect(repo.cancelIfConfirmed('b1')).rejects.toThrow('boom');
    });
  });

  describe('delete', () => {
    it('calls delete on the bookings table with the given id', async () => {
      const builder = makeBuilder({ data: null, error: null });
      (builder.delete as ReturnType<typeof vi.fn>).mockReturnValue(builder);
      const client = makeClient(builder);
      const repo = new SupabaseBookingRepository(client);

      await repo.delete('b1');

      expect(client.from).toHaveBeenCalledWith('bookings');
      expect(builder.eq).toHaveBeenCalledWith('id', 'b1');
    });
  });
});

// ---------------------------------------------------------------------------
// SupabaseClientRepository
// ---------------------------------------------------------------------------

describe('SupabaseClientRepository', () => {
  describe('getAll', () => {
    it('filters by role=client and maps rows to domain Clients', async () => {
      const builder = makeBuilder({ data: [profileRow], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseClientRepository(client);

      const result = await repo.getAll();

      expect(builder.eq).toHaveBeenCalledWith('role', 'client');
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('c1');
      expect(result[0].email).toBe('maria@example.com');
      expect(result[0].name).toBe('María González');
    });

    it('falls back to email as name when full_name is null', async () => {
      const row: UserProfileRow = { ...profileRow, full_name: null };
      const builder = makeBuilder({ data: [row], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseClientRepository(client);

      const result = await repo.getAll();

      expect(result[0].name).toBe('maria@example.com');
    });
  });

  describe('getById', () => {
    it('returns null on error', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'not found' } });
      const client = makeClient(builder);
      const repo = new SupabaseClientRepository(client);

      expect(await repo.getById('unknown')).toBeNull();
    });

    it('returns a mapped Client when found', async () => {
      const builder = makeBuilder({ data: profileRow, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseClientRepository(client);

      const result = await repo.getById('c1');
      expect(result?.id).toBe('c1');
      expect(result?.phone).toBe('+34 611 000 001');
    });
  });

  describe('getByEmail', () => {
    it('filters by email column', async () => {
      const builder = makeBuilder({ data: profileRow, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseClientRepository(client);

      await repo.getByEmail('maria@example.com');

      expect(builder.eq).toHaveBeenCalledWith('email', 'maria@example.com');
    });
  });

  describe('save', () => {
    it('upserts with role=client and mapped fields', async () => {
      const builder = makeBuilder({ data: null, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseClientRepository(client);

      await repo.save({
        id: 'c1',
        name: 'María',
        email: 'maria@example.com',
        phone: '+34 000',
        status: 'active',
        createdAt: new Date(),
      });

      expect(builder.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'c1', role: 'client', full_name: 'María' }),
      );
    });
  });
});

// ---------------------------------------------------------------------------
// SupabaseTrainerRepository
// ---------------------------------------------------------------------------

describe('SupabaseTrainerRepository', () => {
  describe('getAll', () => {
    it('fetches trainers and today schedule in parallel, builds Trainer with available slots', async () => {
      // Two separate from() calls — one for trainers, one for trainer_schedules
      const trainersBuilder = makeBuilder({ data: [trainerRow], error: null });
      const scheduleBuilder = makeBuilder({ data: [scheduleRow], error: null });

      let call = 0;
      const mockClient = {
        from: vi.fn().mockImplementation(() => (call++ === 0 ? trainersBuilder : scheduleBuilder)),
      } as unknown as SupabaseClient;

      const repo = new SupabaseTrainerRepository(mockClient);
      const result = await repo.getAll();

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('t1');
      expect(result[0].availableSlots).toContain('09:00');
    });

    it('returns trainers with empty slots when no schedule rows exist for today', async () => {
      const trainersBuilder = makeBuilder({ data: [trainerRow], error: null });
      const scheduleBuilder = makeBuilder({ data: [], error: null });

      let call = 0;
      const mockClient = {
        from: vi.fn().mockImplementation(() => (call++ === 0 ? trainersBuilder : scheduleBuilder)),
      } as unknown as SupabaseClient;

      const repo = new SupabaseTrainerRepository(mockClient);
      const result = await repo.getAll();

      expect(result[0].availableSlots).toEqual([]);
    });
  });

  describe('getByAuthUserId', () => {
    it('returns null when no trainer matches the auth user id', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'not found' } });
      const client = makeClient(builder);

      const repo = new SupabaseTrainerRepository(client);
      const result = await repo.getByAuthUserId('unknown-user');

      expect(result).toBeNull();
    });

    it('returns the trainer with today available slots when found', async () => {
      const trainerBuilder = makeBuilder({ data: trainerRow, error: null });
      const scheduleBuilder = makeBuilder({ data: [scheduleRow], error: null });

      let call = 0;
      const mockClient = {
        from: vi.fn().mockImplementation(() => (call++ === 0 ? trainerBuilder : scheduleBuilder)),
      } as unknown as SupabaseClient;

      const repo = new SupabaseTrainerRepository(mockClient);
      const result = await repo.getByAuthUserId('u1');

      expect(result).not.toBeNull();
      expect(result!.id).toBe('t1');
      expect(result!.userId).toBe('u1');
      expect(result!.availableSlots).toContain('09:00');
    });
  });

  describe('getSchedule', () => {
    it('returns null when no schedule rows exist for trainer', async () => {
      const scheduleBuilder = makeBuilder({ data: [], error: null });
      const trainerBuilder = makeBuilder({ data: { name: 'Diego' }, error: null });

      let call = 0;
      const mockClient = {
        from: vi.fn().mockImplementation(() => (call++ === 0 ? scheduleBuilder : trainerBuilder)),
      } as unknown as SupabaseClient;

      const repo = new SupabaseTrainerRepository(mockClient);
      const result = await repo.getSchedule('t1');

      expect(result).toBeNull();
    });

    it('returns a TrainerSchedule built from schedule rows', async () => {
      const scheduleBuilder = makeBuilder({ data: [scheduleRow], error: null });
      const trainerBuilder = makeBuilder({ data: { name: 'Diego Lamas' }, error: null });

      let call = 0;
      const mockClient = {
        from: vi.fn().mockImplementation(() => (call++ === 0 ? scheduleBuilder : trainerBuilder)),
      } as unknown as SupabaseClient;

      const repo = new SupabaseTrainerRepository(mockClient);
      const result = await repo.getSchedule('t1');

      expect(result).not.toBeNull();
      expect(result!.trainerId).toBe('t1');
      expect(result!.trainerName).toBe('Diego Lamas');
    });
  });

  describe('saveSchedule', () => {
    it('upserts rows for SCHEDULE_WEEKS calendar weeks', async () => {
      const builder = makeBuilder({ data: null, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseTrainerRepository(client);

      const schedule = {
        trainerId: 't1',
        trainerName: 'Diego',
        weeklySchedule: [
          { day: 'Lunes', slots: [{ time: '09:00', available: true }] },
          { day: 'Martes', slots: [] },
          { day: 'Miércoles', slots: [] },
          { day: 'Jueves', slots: [] },
          { day: 'Viernes', slots: [] },
          { day: 'Sábado', slots: [] },
        ],
      };

      await repo.saveSchedule(schedule);

      expect(builder.upsert).toHaveBeenCalledOnce();
      const [rows] = (builder.upsert as ReturnType<typeof vi.fn>).mock.calls[0];
      // 1 slot × 4 weeks = 4 rows
      expect(rows).toHaveLength(4);
      expect(rows[0].trainer_id).toBe('t1');
      expect(rows[0].time_slot).toBe('09:00');
    });

    it('marca como no disponibles las horas fuera del horario vigente en cada fecha (horario hito 3)', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-14T15:00:00Z')); // lunes
      try {
        const builder = makeBuilder({ data: null, error: null });
        const repo = new SupabaseTrainerRepository(makeClient(builder));
        const saturdayClosed = DEFAULT_BUSINESS_HOURS.map(d =>
          d.weekday === 6 ? { weekday: 6, isOpen: false, opensAt: null, lastStartAt: null } : { ...d },
        );
        const businessHours = [
          { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
          { effectiveFrom: '2026-12-26', hours: saturdayClosed },
        ];

        await repo.saveSchedule(
          {
            trainerId: 't1',
            trainerName: 'Diego',
            weeklySchedule: [
              { day: 'Lunes', slots: [{ time: '10:00', available: true }] },
              { day: 'Martes', slots: [] },
              { day: 'Miércoles', slots: [] },
              { day: 'Jueves', slots: [] },
              { day: 'Viernes', slots: [] },
              { day: 'Sábado', slots: [{ time: '12:00', available: true }] },
            ],
          },
          businessHours,
        );

        const [rows] = (builder.upsert as ReturnType<typeof vi.fn>).mock.calls[0];
        const saturdays = (rows as { date: string; time_slot: string; is_available: boolean }[])
          .filter(r => r.time_slot === '12:00')
          .map(r => [r.date, r.is_available]);
        expect(saturdays).toEqual([
          ['2026-12-19', true],
          ['2026-12-26', false],
          ['2027-01-02', false],
          ['2027-01-09', false],
        ]);
        const mondays = (rows as { time_slot: string; is_available: boolean }[]).filter(r => r.time_slot === '10:00');
        expect(mondays.every(r => r.is_available)).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('translates the database rejection of a slot outside business hours (horario hito 2)', async () => {
      const builder = makeBuilder({ data: null, error: null });
      builder.upsert = vi.fn().mockResolvedValue({
        data: null,
        error: { code: 'P0001', message: 'outside_business_hours', hint: '2026-11-22 09:00' },
      });
      const repo = new SupabaseTrainerRepository(makeClient(builder));

      const error = await repo
        .saveSchedule({ trainerId: 't1', trainerName: 'Diego', weeklySchedule: [{ day: 'Lunes', slots: [{ time: '09:00', available: true }] }] })
        .catch((e) => e);

      expect(error).toBeInstanceOf(TrainerValidationError);
      expect(error.message).toBe(
        'Hay horas marcadas fuera del horario de atención del gimnasio. Vuelve a cargar la página y guarda de nuevo.',
      );
    });

    it('keeps other database errors as they are', async () => {
      const builder = makeBuilder({ data: null, error: null });
      builder.upsert = vi.fn().mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } });
      const repo = new SupabaseTrainerRepository(makeClient(builder));

      await expect(
        repo.saveSchedule({ trainerId: 't1', trainerName: 'Diego', weeklySchedule: [{ day: 'Lunes', slots: [{ time: '09:00', available: true }] }] }),
      ).rejects.toThrow('permission denied');
    });
  });
});

// ---------------------------------------------------------------------------
// SupabaseProgramRepository
// ---------------------------------------------------------------------------

describe('SupabaseProgramRepository atomic session functions', () => {
  const makeRpcClient = (result: { data: unknown; error: { message: string } | null }) => {
    const rpc = vi.fn().mockResolvedValue(result);
    return { client: { rpc } as unknown as SupabaseClient, rpc };
  };

  it('consumeSession calls consume_program_session and maps the returned row', async () => {
    const { client, rpc } = makeRpcClient({ data: [{ ...programRow, used_sessions: 8 }], error: null });

    const result = await new SupabaseProgramRepository(client).consumeSession('p1');

    expect(rpc).toHaveBeenCalledWith('consume_program_session', { p_program_id: 'p1' });
    expect(result?.id).toBe('p1');
    expect(result?.usedSessions).toBe(8);
  });

  it('consumeSession returns null when the function updates no row', async () => {
    const { client } = makeRpcClient({ data: [], error: null });

    await expect(new SupabaseProgramRepository(client).consumeSession('p1')).resolves.toBeNull();
  });

  it('restoreSession calls restore_program_session', async () => {
    const { client, rpc } = makeRpcClient({ data: [{ ...programRow, used_sessions: 2 }], error: null });

    const result = await new SupabaseProgramRepository(client).restoreSession('p1');

    expect(rpc).toHaveBeenCalledWith('restore_program_session', { p_program_id: 'p1' });
    expect(result?.usedSessions).toBe(2);
  });

  it('restoreSession returns null when the function updates no row', async () => {
    const { client } = makeRpcClient({ data: [], error: null });

    await expect(new SupabaseProgramRepository(client).restoreSession('p1')).resolves.toBeNull();
  });

  it('throws when the function call fails', async () => {
    const { client } = makeRpcClient({ data: null, error: { message: 'rpc failed' } });

    await expect(new SupabaseProgramRepository(client).consumeSession('p1')).rejects.toThrow('rpc failed');
  });
});

describe('SupabaseProgramRepository', () => {
  describe('getAll', () => {
    it('maps ProgramRows to domain Programs', async () => {
      const builder = makeBuilder({ data: [programRow], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseProgramRepository(client);

      const result = await repo.getAll();

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('p1');
      expect(result[0].totalSessions).toBe(20);
      expect(result[0].startDate).toBeInstanceOf(Date);
    });
  });

  describe('getByClient', () => {
    it('uses .contains() with a JSON-stringified array, since client_ids is jsonb', async () => {
      const builder = makeBuilder({ data: [programRow], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseProgramRepository(client);

      await repo.getByClient('c1');

      expect(builder.contains).toHaveBeenCalledWith('client_ids', JSON.stringify(['c1']));
    });
  });

  describe('getByTrainer', () => {
    it('filters by trainer_id', async () => {
      const builder = makeBuilder({ data: [programRow], error: null });
      const client = makeClient(builder);
      const repo = new SupabaseProgramRepository(client);

      await repo.getByTrainer('t1');

      expect(builder.eq).toHaveBeenCalledWith('trainer_id', 't1');
    });
  });

  describe('create', () => {
    it('inserts without id, selects the created row, and returns a mapped Program', async () => {
      const builder = makeBuilder({ data: programRow, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseProgramRepository(client);

      const result = await repo.create({
        name: 'Fuerza',
        description: 'Desc',
        trainerId: 't1',
        clientIds: ['c1'],
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-06-30'),
        totalSessions: 20,
        usedSessions: 5,
        status: 'active',
      });

      expect(client.from).toHaveBeenCalledWith('programs');
      expect(builder.insert).toHaveBeenCalledWith(
        expect.objectContaining({ trainer_id: 't1', total_sessions: 20 }),
      );
      expect(builder.insert).toHaveBeenCalledWith(
        expect.not.objectContaining({ id: expect.anything() }),
      );
      expect(builder.select).toHaveBeenCalled();
      expect(builder.single).toHaveBeenCalled();
      expect(result.id).toBe('p1');
      expect(result.trainerId).toBe('t1');
    });

    it('throws when Supabase returns an error', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'insert failed' } });
      const client = makeClient(builder);
      const repo = new SupabaseProgramRepository(client);

      await expect(
        repo.create({
          name: 'Fuerza',
          description: 'Desc',
          trainerId: 't1',
          clientIds: ['c1'],
          startDate: new Date('2026-01-01'),
          endDate: new Date('2026-06-30'),
          totalSessions: 20,
          usedSessions: 5,
          status: 'active',
        }),
      ).rejects.toThrow('insert failed');
    });
  });

  describe('save', () => {
    it('updates the existing row by id with the ProgramMapper fields', async () => {
      const builder = makeBuilder({ data: null, error: null });
      const client = makeClient(builder);
      const repo = new SupabaseProgramRepository(client);

      await repo.save({
        id: 'p1',
        name: 'Fuerza',
        description: 'Desc',
        trainerId: 't1',
        clientIds: ['c1'],
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-06-30'),
        totalSessions: 20,
        usedSessions: 5,
        status: 'active',
      });

      expect(builder.update).toHaveBeenCalledWith(
        expect.objectContaining({ trainer_id: 't1', total_sessions: 20 }),
      );
      expect(builder.update).toHaveBeenCalledWith(
        expect.not.objectContaining({ id: expect.anything() }),
      );
      expect(builder.eq).toHaveBeenCalledWith('id', 'p1');
    });
  });

  describe('getById', () => {
    it('returns null when not found', async () => {
      const builder = makeBuilder({ data: null, error: { message: 'not found' } });
      const client = makeClient(builder);
      const repo = new SupabaseProgramRepository(client);

      expect(await repo.getById('unknown')).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
// SupabaseDataService
// ---------------------------------------------------------------------------

describe('SupabaseDataService', () => {
  it('exposes clients, trainers, bookings and programs repositories', () => {
    const builder = makeBuilder({ data: [], error: null });
    const client = makeClient(builder);
    const service = new SupabaseDataService(client);

    expect(service.clients).toBeDefined();
    expect(service.trainers).toBeDefined();
    expect(service.bookings).toBeDefined();
    expect(service.programs).toBeDefined();
    expect(service.businessHours).toBeInstanceOf(SupabaseBusinessHoursRepository);
  });

  it('initialize() resolves without error', async () => {
    const builder = makeBuilder({ data: [], error: null });
    const client = makeClient(builder);
    const service = new SupabaseDataService(client);

    await expect(service.initialize()).resolves.toBeUndefined();
  });

  it('clear() resolves without error', async () => {
    const builder = makeBuilder({ data: [], error: null });
    const client = makeClient(builder);
    const service = new SupabaseDataService(client);

    await expect(service.clear()).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Reservar y cancelar junto con el plan (RPC atómicas, hito 1 de planes)
// ---------------------------------------------------------------------------

describe('Reservas y planes en una sola operación', () => {
  const makeRpcClient = (result: { data: unknown; error: { message: string; code?: string; hint?: string } | null }) => {
    const rpc = vi.fn().mockResolvedValue(result);
    return { client: { rpc } as unknown as SupabaseClient, rpc };
  };
  const newBooking = {
    clientId: 'c1',
    trainerId: 't1',
    trainerName: 'Diego Lamas',
    date: new Date(2026, 4, 11),
    time: '09:00',
    duration: 60,
    zone: 'gym' as const,
    status: 'confirmed' as const,
    startsAt: new Date('2026-05-11T14:00:00.000Z'),
    clientTimezone: 'America/Lima',
  };

  describe('createWithProgram', () => {
    it('reserva con book_with_program y devuelve la cita con el plan del que salió la sesión', async () => {
      const { client, rpc } = makeRpcClient({ data: [{ ...bookingRow, program_id: 'p1' }], error: null });

      const result = await new SupabaseBookingRepository(client).createWithProgram(newBooking);

      expect(rpc).toHaveBeenCalledWith('book_with_program', {
        p_booking: expect.objectContaining({
          client_id: 'c1',
          trainer_id: 't1',
          date: '2026-05-11',
          time_slot: '09:00',
          zone: 'gym',
          status: 'confirmed',
          starts_at: '2026-05-11T14:00:00.000Z',
          client_timezone: 'America/Lima',
        }),
        p_require_plan: false,
      });
      expect(result.id).toBe('b1');
      expect(result.programId).toBe('p1');
    });

    it('una reserva sin plan vuelve sin programa', async () => {
      const { client } = makeRpcClient({ data: [bookingRow], error: null });

      const result = await new SupabaseBookingRepository(client).createWithProgram(newBooking);

      expect(result.programId).toBeNull();
    });

    it('traduce la reserva duplicada (23505) a BookingDuplicateError', async () => {
      const { client } = makeRpcClient({ data: null, error: { code: '23505', message: 'duplicate key' } });

      await expect(new SupabaseBookingRepository(client).createWithProgram(newBooking)).rejects.toThrow(BookingDuplicateError);
    });

    it('propaga cualquier otro error', async () => {
      const { client } = makeRpcClient({ data: null, error: { message: 'rpc failed' } });

      await expect(new SupabaseBookingRepository(client).createWithProgram(newBooking)).rejects.toThrow('rpc failed');
    });

    it('sin opciones no exige plan; con requirePlan lo pide a la base', async () => {
      const { client, rpc } = makeRpcClient({ data: [bookingRow], error: null });
      const repo = new SupabaseBookingRepository(client);

      await repo.createWithProgram(newBooking);
      await repo.createWithProgram(newBooking, { requirePlan: true });

      expect(rpc.mock.calls[0][1]).toMatchObject({ p_require_plan: false });
      expect(rpc.mock.calls[1][1]).toMatchObject({ p_require_plan: true });
    });

    it('traduce plan_required de la base a BookingPlanRequiredError con su motivo', async () => {
      const { client } = makeRpcClient({ data: null, error: { code: 'P0001', message: 'plan_required:no_sessions' } });

      const error = await new SupabaseBookingRepository(client)
        .createWithProgram(newBooking, { requirePlan: true })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BookingPlanRequiredError);
      expect((error as BookingPlanRequiredError).reason).toBe('no_sessions');
    });

    it('fuera de fechas lee el periodo del plan desde el HINT', async () => {
      const { client } = makeRpcClient({
        data: null,
        error: { code: 'P0001', message: 'plan_required:out_of_range', hint: '2026-12-12,2027-01-11' },
      });

      const error = await new SupabaseBookingRepository(client)
        .createWithProgram(newBooking, { requirePlan: true })
        .catch((e: unknown) => e);

      expect((error as BookingPlanRequiredError).reason).toBe('out_of_range');
      expect((error as BookingPlanRequiredError).window).toEqual({ start: '2026-12-12', end: '2027-01-11' });
    });
  });

  describe('rescheduleWithProgram', () => {
    const target = {
      trainerId: 't2',
      trainerName: 'Entrenador Ana',
      date: new Date(2026, 10, 20),
      time: '09:00',
      zone: 'gabinete' as const,
      startsAt: new Date('2026-11-20T14:00:00.000Z'),
      clientTimezone: 'America/Lima',
    };

    it('mueve la cita con reschedule_booking_with_program y devuelve la cita movida', async () => {
      const moved = { ...bookingRow, trainer_id: 't2', date: '2026-11-20', time_slot: '09:00', zone: 'gabinete' };
      const { client, rpc } = makeRpcClient({ data: [moved], error: null });

      const result = await new SupabaseBookingRepository(client).rescheduleWithProgram('b1', 'c1', target);

      expect(rpc).toHaveBeenCalledWith('reschedule_booking_with_program', {
        p_booking_id: 'b1',
        p_client_id: 'c1',
        p_target: {
          trainer_id: 't2',
          trainer_name: 'Entrenador Ana',
          date: '2026-11-20',
          time_slot: '09:00',
          zone: 'gabinete',
          starts_at: '2026-11-20T14:00:00.000Z',
          client_timezone: 'America/Lima',
        },
        p_require_plan: false,
      });
      expect(result?.trainerId).toBe('t2');
      expect(result?.time).toBe('09:00');
    });

    it('pasa requirePlan a la base', async () => {
      const { client, rpc } = makeRpcClient({ data: [bookingRow], error: null });

      await new SupabaseBookingRepository(client).rescheduleWithProgram('b1', 'c1', target, { requirePlan: true });

      expect(rpc.mock.calls[0][1]).toMatchObject({ p_require_plan: true });
    });

    it('devuelve null si la cita ya no está confirmada o no es del cliente', async () => {
      const { client } = makeRpcClient({ data: [], error: null });

      await expect(new SupabaseBookingRepository(client).rescheduleWithProgram('b1', 'c1', target)).resolves.toBeNull();
    });

    it('traduce 23505 a BookingDuplicateError y plan_required a BookingPlanRequiredError', async () => {
      const duplicate = makeRpcClient({ data: null, error: { code: '23505', message: 'duplicate key' } });
      await expect(new SupabaseBookingRepository(duplicate.client).rescheduleWithProgram('b1', 'c1', target))
        .rejects.toThrow(BookingDuplicateError);

      const noPlan = makeRpcClient({ data: null, error: { code: 'P0001', message: 'plan_required:no_plan' } });
      await expect(new SupabaseBookingRepository(noPlan.client).rescheduleWithProgram('b1', 'c1', target, { requirePlan: true }))
        .rejects.toThrow(BookingPlanRequiredError);
    });

    it('traduce plan_required:frozen con el periodo congelado (hito 4)', async () => {
      const { client } = makeRpcClient({
        data: null,
        error: { code: 'P0001', message: 'plan_required:frozen', hint: '2026-12-14,2026-12-18' },
      });

      const error = await new SupabaseBookingRepository(client).rescheduleWithProgram('b1', 'c1', target).catch(e => e);

      expect(error).toBeInstanceOf(BookingPlanRequiredError);
      expect(error.reason).toBe('frozen');
      expect(error.window).toEqual({ start: '2026-12-14', end: '2026-12-18' });
    });

    it('traduce plan_required:gym_only del plan dúo (hito 5)', async () => {
      const { client } = makeRpcClient({ data: null, error: { code: 'P0001', message: 'plan_required:gym_only' } });

      const error = await new SupabaseBookingRepository(client).rescheduleWithProgram('b1', 'c1', target).catch(e => e);

      expect(error).toBeInstanceOf(BookingPlanRequiredError);
      expect(error.reason).toBe('gym_only');
    });

    it('lee la reserva dúo que devuelve la base (hito 5)', async () => {
      const { client } = makeRpcClient({ data: [{ ...bookingRow, is_duo: true }], error: null });

      const result = await new SupabaseBookingRepository(client).rescheduleWithProgram('b1', 'c1', target);

      expect(result?.isDuo).toBe(true);
    });

    it('propaga cualquier otro error', async () => {
      const { client } = makeRpcClient({ data: null, error: { message: 'boom' } });

      await expect(new SupabaseBookingRepository(client).rescheduleWithProgram('b1', 'c1', target)).rejects.toThrow('boom');
    });
  });

  describe('cancelWithProgram', () => {
    it('cancela con cancel_booking_with_program solo para ese cliente y devuelve la cita cancelada', async () => {
      const { client, rpc } = makeRpcClient({ data: [{ ...bookingRow, status: 'cancelled', program_id: 'p1' }], error: null });

      const result = await new SupabaseBookingRepository(client).cancelWithProgram('b1', 'c1');

      expect(rpc).toHaveBeenCalledWith('cancel_booking_with_program', { p_booking_id: 'b1', p_client_id: 'c1' });
      expect(result?.status).toBe('cancelled');
      expect(result?.programId).toBe('p1');
    });

    it('devuelve null si la cita ya no estaba confirmada', async () => {
      const { client } = makeRpcClient({ data: [], error: null });

      await expect(new SupabaseBookingRepository(client).cancelWithProgram('b1', 'c1')).resolves.toBeNull();
    });

    it('propaga el error de la base de datos', async () => {
      const { client } = makeRpcClient({ data: null, error: { message: 'rpc failed' } });

      await expect(new SupabaseBookingRepository(client).cancelWithProgram('b1', 'c1')).rejects.toThrow('rpc failed');
    });
  });

  describe('freeze (hito 4)', () => {
    it('congela con freeze_program y devuelve el plan y las citas canceladas', async () => {
      const { client, rpc } = makeRpcClient({
        data: {
          program: { ...programRow, status: 'frozen', end_date: '2027-01-20', freezes: [{ start: '2026-12-14', end: '2026-12-18' }] },
          cancelled: 2,
        },
        error: null,
      });

      const result = await new SupabaseProgramRepository(client).freeze('p1', '2026-12-14', 5);

      expect(rpc).toHaveBeenCalledWith('freeze_program', { p_program_id: 'p1', p_start: '2026-12-14', p_days: 5 });
      expect(result.cancelled).toBe(2);
      expect(result.program).toMatchObject({ id: 'p1', status: 'frozen', freezes: [{ start: '2026-12-14', end: '2026-12-18' }] });
      expect(result.program.endDate).toEqual(new Date(2027, 0, 20));
    });

    it('traduce freeze:<motivo> a ProgramFreezeError', async () => {
      const { client } = makeRpcClient({ data: null, error: { code: 'P0001', message: 'freeze:overlap' } });

      const error = await new SupabaseProgramRepository(client).freeze('p1', '2026-12-14', 5).catch(e => e);

      expect(error).toBeInstanceOf(ProgramFreezeError);
      expect(error.reason).toBe('overlap');
    });

    it('con extensión envía p_extension y la nota (hito 11)', async () => {
      const { client, rpc } = makeRpcClient({
        data: {
          program: {
            ...programRow,
            status: 'frozen',
            freezes: [{ start: '2026-12-14', end: '2027-01-02', extension_days: 13, note: 'Indicación médica' }],
          },
          cancelled: 0,
        },
        error: null,
      });

      const result = await new SupabaseProgramRepository(client).freeze('p1', '2026-12-14', 20, { note: 'Indicación médica' });

      expect(rpc).toHaveBeenCalledWith('freeze_program', {
        p_program_id: 'p1',
        p_start: '2026-12-14',
        p_days: 20,
        p_extension: true,
        p_note: 'Indicación médica',
      });
      expect(result.program.freezes).toEqual([
        { start: '2026-12-14', end: '2027-01-02', extensionDays: 13, note: 'Indicación médica' },
      ]);
    });

    it('traduce freeze:note_required (hito 11)', async () => {
      const { client } = makeRpcClient({ data: null, error: { code: 'P0001', message: 'freeze:note_required' } });

      const error = await new SupabaseProgramRepository(client).freeze('p1', '2026-12-14', 20, { note: '' }).catch(e => e);

      expect(error).toBeInstanceOf(ProgramFreezeError);
      expect(error.reason).toBe('note_required');
    });

    it('propaga cualquier otro error', async () => {
      const { client } = makeRpcClient({ data: null, error: { message: 'boom' } });

      await expect(new SupabaseProgramRepository(client).freeze('p1', '2026-12-14', 5)).rejects.toThrow('boom');
    });
  });

  describe('recomputeDates', () => {
    it('recalcula las fechas del plan con recompute_program_dates', async () => {
      const { client, rpc } = makeRpcClient({
        data: [{ ...programRow, plan_type: 'monthly', duration_months: 1, duration_days: null, start_date: '2026-12-15', end_date: '2027-01-14', auto_dates: true }],
        error: null,
      });

      const result = await new SupabaseProgramRepository(client).recomputeDates('p1');

      expect(rpc).toHaveBeenCalledWith('recompute_program_dates', { p_program_id: 'p1' });
      expect(result?.endDate).toEqual(new Date(2027, 0, 14));
    });

    it('devuelve null si el plan no existe', async () => {
      const { client } = makeRpcClient({ data: [], error: null });

      await expect(new SupabaseProgramRepository(client).recomputeDates('p1')).resolves.toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
// Horario de atención (PRD horario-atencion-gym, hito 1)
// ---------------------------------------------------------------------------

describe('SupabaseBusinessHoursRepository', () => {
  const week = (from: string, saturdayLast = '13:00:00') => [
    { effective_from: from, weekday: 0, is_open: false, opens_at: null, last_start_at: null },
    ...[1, 2, 3, 4, 5].map(weekday => ({ effective_from: from, weekday, is_open: true, opens_at: '06:00:00', last_start_at: '20:00:00' })),
    { effective_from: from, weekday: 6, is_open: true, opens_at: '06:00:00', last_start_at: saturdayLast },
  ];
  const rows = week('2000-01-01');

  const orderedBuilder = (result: { data: unknown; error: { message: string } | null }) => {
    const builder = makeBuilder(result);
    builder.order = vi.fn().mockReturnValue(builder);
    return builder;
  };

  const rpcClient = (result: { data: unknown; error: { message: string; code?: string } | null }) =>
    ({ from: vi.fn(), rpc: vi.fn().mockResolvedValue(result) }) as unknown as SupabaseClient & { rpc: ReturnType<typeof vi.fn> };

  it('lee los 7 días ordenados y deja las horas como HH:mm', async () => {
    // Las filas llegan desordenadas: el repositorio las indexa por día
    const builder = orderedBuilder({ data: [...rows].reverse(), error: null });
    const client = makeClient(builder);

    const schedule = await new SupabaseBusinessHoursRepository(client).getSchedule();

    expect(client.from).toHaveBeenCalledWith('gym_business_hours');
    expect(schedule).toHaveLength(1);
    expect(schedule[0].effectiveFrom).toBe('2000-01-01');
    const weekly = schedule[0].hours;
    expect(weekly).toHaveLength(7);
    expect(weekly[0]).toEqual({ weekday: 0, isOpen: false, opensAt: null, lastStartAt: null });
    expect(weekly[1]).toEqual({ weekday: 1, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' });
    expect(weekly[6]).toEqual({ weekday: 6, isOpen: true, opensAt: '06:00', lastStartAt: '13:00' });
  });

  it('agrupa las versiones por fecha de vigencia, de la más antigua a la más nueva (horario hito 3)', async () => {
    const data = [...week('2026-12-20', '12:00:00'), ...rows].reverse();
    const client = makeClient(orderedBuilder({ data, error: null }));

    const schedule = await new SupabaseBusinessHoursRepository(client).getSchedule();

    expect(schedule.map(v => v.effectiveFrom)).toEqual(['2000-01-01', '2026-12-20']);
    expect(schedule[0].hours[6].lastStartAt).toBe('13:00');
    expect(schedule[1].hours[6].lastStartAt).toBe('12:00');
  });

  it('avisa si no puede leer el horario en vez de asumir uno', async () => {
    const client = makeClient(orderedBuilder({ data: null, error: { message: 'permission denied' } }));

    await expect(new SupabaseBusinessHoursRepository(client).getSchedule()).rejects.toThrow(
      'No se pudo leer el horario de atención'
    );
  });

  it('avisa si al horario le faltan días', async () => {
    const client = makeClient(orderedBuilder({ data: rows.slice(0, 6), error: null }));

    await expect(new SupabaseBusinessHoursRepository(client).getSchedule()).rejects.toThrow(
      'No se pudo leer el horario de atención'
    );
  });

  it('avisa si una versión nueva llega incompleta', async () => {
    const client = makeClient(orderedBuilder({ data: [...rows, ...week('2026-12-20').slice(0, 5)], error: null }));

    await expect(new SupabaseBusinessHoursRepository(client).getSchedule()).rejects.toThrow('faltan días');
  });

  it('avisa si no hay horario', async () => {
    const client = makeClient(orderedBuilder({ data: [], error: null }));

    await expect(new SupabaseBusinessHoursRepository(client).getSchedule()).rejects.toThrow('faltan días');
  });

  it('pregunta a la base si el usuario es administrador del gimnasio', async () => {
    const client = rpcClient({ data: true, error: null });

    await expect(new SupabaseBusinessHoursRepository(client).isAdmin()).resolves.toBe(true);
    expect(client.rpc).toHaveBeenCalledWith('is_gym_admin');
  });

  it('si no puede saber si es administrador, lo trata como que no lo es', async () => {
    const client = rpcClient({ data: null, error: { message: 'network' } });

    await expect(new SupabaseBusinessHoursRepository(client).isAdmin()).resolves.toBe(false);
  });

  const hours = [
    { weekday: 0, isOpen: false, opensAt: null, lastStartAt: null },
    ...[1, 2, 3, 4, 5].map(weekday => ({ weekday, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' })),
    { weekday: 6, isOpen: false, opensAt: null, lastStartAt: null },
  ];
  const days = hours.map(d => ({ weekday: d.weekday, is_open: d.isOpen, opens_at: d.opensAt, last_start_at: d.lastStartAt }));

  it('guarda el horario nuevo con su fecha de vigencia', async () => {
    const client = rpcClient({ data: 'change-1', error: null });

    await new SupabaseBusinessHoursRepository(client).save('2026-12-20', hours);

    expect(client.rpc).toHaveBeenCalledWith('save_gym_business_hours', { p_effective_from: '2026-12-20', p_days: days });
  });

  it.each([
    ['business_hours:not_admin', 'not_admin', 'Solo un administrador del gimnasio puede cambiar el horario de atención'],
    ['business_hours:past_date', 'past_date', 'El horario nuevo debe regir desde hoy o una fecha futura'],
    ['business_hours:invalid', 'invalid', 'El horario tiene datos incorrectos. Revisa las horas de cada día.'],
  ])('traduce el rechazo %s de la base', async (message, reason, text) => {
    const client = rpcClient({ data: null, error: { code: 'P0001', message } });

    const error = await new SupabaseBusinessHoursRepository(client).save('2026-12-20', hours).catch(e => e);

    expect(error).toBeInstanceOf(BusinessHoursSaveError);
    expect(error.reason).toBe(reason);
    expect(error.message).toBe(text);
  });

  it('deja los demás errores al guardar como están', async () => {
    const client = rpcClient({ data: null, error: { code: '08006', message: 'connection failure' } });

    await expect(new SupabaseBusinessHoursRepository(client).save('2026-12-20', hours)).rejects.toThrow(
      'No se pudo guardar el horario de atención: connection failure'
    );
  });

  it('cuenta las reservas que quedarían fuera del horario propuesto', async () => {
    const client = rpcClient({ data: 3, error: null });

    await expect(new SupabaseBusinessHoursRepository(client).countBookingsOutside('2026-12-20', hours)).resolves.toBe(3);
    expect(client.rpc).toHaveBeenCalledWith('count_bookings_outside_business_hours', { p_effective_from: '2026-12-20', p_days: days });
  });

  it('traduce el rechazo al contar si no es administrador', async () => {
    const client = rpcClient({ data: null, error: { code: 'P0001', message: 'business_hours:not_admin' } });

    const error = await new SupabaseBusinessHoursRepository(client).countBookingsOutside('2026-12-20', hours).catch(e => e);

    expect(error).toBeInstanceOf(BusinessHoursSaveError);
    expect(error.reason).toBe('not_admin');
  });

  it('lista el historial de cambios con quién lo hizo y el horario guardado', async () => {
    const client = rpcClient({
      data: [{ id: 'c1', changed_at: '2026-12-13T15:00:00+00:00', effective_from: '2026-12-20', changed_by_name: 'Diego', days }],
      error: null,
    });

    const changes = await new SupabaseBusinessHoursRepository(client).listChanges();

    expect(client.rpc).toHaveBeenCalledWith('list_gym_business_hours_changes');
    expect(changes).toEqual([
      { id: 'c1', changedAt: '2026-12-13T15:00:00+00:00', effectiveFrom: '2026-12-20', changedByName: 'Diego', hours },
    ]);
  });

  it('avisa si no puede leer el historial', async () => {
    const client = rpcClient({ data: null, error: { code: 'P0001', message: 'business_hours:not_admin' } });

    const error = await new SupabaseBusinessHoursRepository(client).listChanges().catch(e => e);

    expect(error).toBeInstanceOf(BusinessHoursSaveError);
  });
});

// ---------------------------------------------------------------------------
// Ajustes del gimnasio: exigir plan para reservar (planes hito 12)
// ---------------------------------------------------------------------------

describe('SupabaseGymSettingsRepository', () => {
  const rpcClient = (result: { data: unknown; error: { message: string; code?: string } | null }) =>
    ({ from: vi.fn(), rpc: vi.fn().mockResolvedValue(result) }) as unknown as SupabaseClient & { rpc: ReturnType<typeof vi.fn> };

  it('lee si se exige plan con gym_require_plan', async () => {
    const client = rpcClient({ data: true, error: null });

    await expect(new SupabaseGymSettingsRepository(client).getRequirePlan()).resolves.toBe(true);
    expect(client.rpc).toHaveBeenCalledWith('gym_require_plan');
  });

  it('solo un true explícito lo enciende', async () => {
    await expect(new SupabaseGymSettingsRepository(rpcClient({ data: null, error: null })).getRequirePlan()).resolves.toBe(false);
    await expect(new SupabaseGymSettingsRepository(rpcClient({ data: 'true', error: null })).getRequirePlan()).resolves.toBe(false);
  });

  it('si no puede leerlo, falla en lugar de suponer un valor', async () => {
    const client = rpcClient({ data: null, error: { message: 'timeout' } });

    await expect(new SupabaseGymSettingsRepository(client).getRequirePlan()).rejects.toThrow(
      'No se pudo leer los ajustes del gimnasio: timeout',
    );
  });

  it('guarda el ajuste con set_gym_require_plan', async () => {
    const client = rpcClient({ data: true, error: null });

    await expect(new SupabaseGymSettingsRepository(client).setRequirePlan(true)).resolves.toBeUndefined();
    expect(client.rpc).toHaveBeenCalledWith('set_gym_require_plan', { p_enabled: true });
  });

  it('lee si la guía de primeros pasos está encendida con gym_onboarding_guide_enabled', async () => {
    const client = rpcClient({ data: true, error: null });

    await expect(new SupabaseGymSettingsRepository(client).getOnboardingGuideEnabled()).resolves.toBe(true);
    expect(client.rpc).toHaveBeenCalledWith('gym_onboarding_guide_enabled');
  });

  it('la guía solo se enciende con un true explícito', async () => {
    await expect(
      new SupabaseGymSettingsRepository(rpcClient({ data: null, error: null })).getOnboardingGuideEnabled(),
    ).resolves.toBe(false);
  });

  it('si no puede leer la guía, falla', async () => {
    const client = rpcClient({ data: null, error: { message: 'timeout' } });

    await expect(new SupabaseGymSettingsRepository(client).getOnboardingGuideEnabled()).rejects.toThrow(
      'No se pudo leer los ajustes del gimnasio: timeout',
    );
  });

  it('guarda la guía con set_gym_onboarding_guide_enabled', async () => {
    const client = rpcClient({ data: true, error: null });

    await expect(new SupabaseGymSettingsRepository(client).setOnboardingGuideEnabled(true)).resolves.toBeUndefined();
    expect(client.rpc).toHaveBeenCalledWith('set_gym_onboarding_guide_enabled', { p_enabled: true });
  });

  it('traduce el rechazo de la guía por no ser administrador', async () => {
    const client = rpcClient({ data: null, error: { message: 'gym_settings:not_admin', code: 'P0001' } });

    await expect(new SupabaseGymSettingsRepository(client).setOnboardingGuideEnabled(true)).rejects.toMatchObject({
      reason: 'not_admin',
    });
  });

  it('traduce el rechazo por no ser administrador', async () => {
    const client = rpcClient({ data: null, error: { message: 'gym_settings:not_admin', code: 'P0001' } });

    const attempt = new SupabaseGymSettingsRepository(client).setRequirePlan(false);
    await expect(attempt).rejects.toBeInstanceOf(GymSettingsSaveError);
    await expect(new SupabaseGymSettingsRepository(client).setRequirePlan(false)).rejects.toMatchObject({ reason: 'not_admin' });
  });

  it('otros errores al guardar se informan con su detalle', async () => {
    const client = rpcClient({ data: null, error: { message: 'connection lost' } });

    await expect(new SupabaseGymSettingsRepository(client).setRequirePlan(true)).rejects.toThrow(
      'No se pudo guardar los ajustes del gimnasio: connection lost',
    );
  });

  it('SupabaseDataService expone los ajustes', () => {
    const service = new SupabaseDataService(rpcClient({ data: null, error: null }));

    expect(service.settings).toBeInstanceOf(SupabaseGymSettingsRepository);
  });
});
