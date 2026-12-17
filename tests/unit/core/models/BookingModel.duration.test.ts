import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BookingModel } from '@/core/models/BookingModel'
import { IDataService } from '@/core/repositories'
import { Booking, RescheduleTarget, Trainer, WeeklyBusinessHours } from '@/core/types'
import { BookingCapacityError, BookingDuplicateError } from '@/core/types/errors'
import { scheduleFrom } from '@/core/utils/businessHours'

// QA #297, hito 5: una reserva dura 60 minutos y ocupa [inicio, inicio + 60). El aforo, la oferta
// de horarios, los duplicados y la ocupación se miden por solape, no por la hora de inicio exacta.

const trainers = {
  getAll: vi.fn(),
  getById: vi.fn(),
  getByAuthUserId: vi.fn(),
  save: vi.fn(),
  saveSchedule: vi.fn(),
  getSchedule: vi.fn(),
}

const bookings = {
  getAll: vi.fn(),
  getById: vi.fn(),
  getByDate: vi.fn(),
  getByTrainer: vi.fn(),
  getByClient: vi.fn(),
  create: vi.fn(),
  createWithProgram: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
  cancelIfConfirmed: vi.fn(),
  cancelWithProgram: vi.fn(),
  rescheduleWithProgram: vi.fn(),
  delete: vi.fn(),
}

const programs = {
  getAll: vi.fn(),
  getById: vi.fn(),
  getByTrainer: vi.fn(),
  getByClient: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  consumeSession: vi.fn(),
  restoreSession: vi.fn(),
  recomputeDates: vi.fn(),
  freeze: vi.fn(),
  delete: vi.fn(),
}

const ALL_DAY_OPEN: WeeklyBusinessHours = [0, 1, 2, 3, 4, 5, 6].map(weekday => ({
  weekday,
  isOpen: true,
  opensAt: '00:00',
  lastStartAt: '23:30',
}))

const businessHours = {
  getSchedule: vi.fn(),
  isAdmin: vi.fn(),
  countBookingsOutside: vi.fn(),
  save: vi.fn(),
  listChanges: vi.fn(),
}

const dataService: IDataService = {
  clients: { getAll: vi.fn(), getById: vi.fn(), getByEmail: vi.fn(), save: vi.fn(), delete: vi.fn() },
  trainers,
  bookings,
  programs,
  businessHours,
  settings: { getRequirePlan: vi.fn(), setRequirePlan: vi.fn(), getOnboardingGuideEnabled: vi.fn(), setOnboardingGuideEnabled: vi.fn() },
  initialize: vi.fn(),
  clear: vi.fn(),
}

const now = new Date(2026, 10, 10, 6, 0)
const day = new Date(2026, 10, 12)

// Franjas cada 30 minutos, como las ofrece el calendario
const john: Trainer = { id: 'trainer1', userId: 'u1', name: 'John', availableSlots: ['09:00', '09:30', '10:00', '10:30'] }

const newBooking: Omit<Booking, 'id'> = {
  clientId: 'client1',
  trainerId: 'trainer1',
  trainerName: 'Entrenador John',
  date: day,
  time: '09:00',
  duration: 60,
  zone: 'gym',
  status: 'confirmed',
}

const taken = (id: string, overrides: Partial<Booking> = {}): Booking => ({
  ...newBooking,
  id,
  clientId: `other-${id}`,
  ...overrides,
})

const many = (count: number, overrides: Partial<Booking>): Booking[] =>
  Array.from({ length: count }, (_, i) => taken(`m${i}`, overrides))

describe('BookingModel: duración de la reserva (QA hito 5)', () => {
  let model: BookingModel

  beforeEach(() => {
    vi.clearAllMocks()
    model = new BookingModel(dataService)
    businessHours.getSchedule.mockResolvedValue(scheduleFrom(ALL_DAY_OPEN))
    trainers.getById.mockResolvedValue(john)
    trainers.getSchedule.mockResolvedValue(null)
    bookings.getByClient.mockResolvedValue([])
    bookings.getByDate.mockResolvedValue([])
    bookings.createWithProgram.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'new' }))
  })

  describe('aforo al reservar', () => {
    it('una reserva de 09:30 ocupa también la segunda mitad de la sesión de 09:00', async () => {
      // 10 cupos del gym con otro entrenador a las 09:30 (hasta las 10:30)
      bookings.getByDate.mockResolvedValue(many(10, { trainerId: 'trainer2', time: '09:30' }))

      await expect(model.createBooking(newBooking, now)).rejects.toThrow(BookingCapacityError)
    })

    it('una reserva de 08:30 (termina a las 09:30) ocupa la primera mitad de la de 09:00', async () => {
      bookings.getByDate.mockResolvedValue(many(10, { trainerId: 'trainer2', time: '08:30' }))

      await expect(model.createBooking(newBooking, now)).rejects.toThrow(BookingCapacityError)
    })

    it('una reserva que termina justo cuando empieza la nueva no ocupa cupo', async () => {
      bookings.getByDate.mockResolvedValue(many(10, { trainerId: 'trainer2', time: '08:00' }))

      await expect(model.createBooking(newBooking, now)).resolves.toMatchObject({ id: 'new' })
    })

    it('un cupo libre en cada media hora basta aunque lleguen reservas distintas', async () => {
      // 08:30 (hasta 09:30) y 09:30 (desde 09:30) nunca están a la vez: pico de 5
      bookings.getByDate.mockResolvedValue([
        ...many(5, { trainerId: 'trainer2', time: '08:30' }),
        ...many(5, { trainerId: 'trainer2', time: '09:30' }).map((b, i) => ({ ...b, id: `n${i}` })),
      ])

      await expect(model.createBooking(newBooking, now)).resolves.toMatchObject({ id: 'new' })
    })

    it('el gabinete (1 cupo) se bloquea con una reserva de media hora antes', async () => {
      bookings.getByDate.mockResolvedValue([taken('g1', { zone: 'gabinete', trainerId: 'trainer2', time: '08:30' })])

      await expect(model.createBooking({ ...newBooking, zone: 'gabinete' }, now)).rejects.toThrow(BookingCapacityError)
    })
  })

  describe('horarios que se ofrecen', () => {
    it('no ofrece la hora si una reserva de media hora después llena al entrenador', async () => {
      bookings.getByDate.mockResolvedValue(many(10, { time: '09:30' }))

      const slots = await model.getAvailableSlots('trainer1', day)

      expect(slots).not.toContain('09:00')
      expect(slots).not.toContain('09:30')
      expect(slots).not.toContain('10:00')
      expect(slots).toContain('10:30')
    })

    it('ofrece la hora siguiente cuando la reserva llena termina justo antes', async () => {
      bookings.getByDate.mockResolvedValue(many(10, { time: '08:30' }))

      const slots = await model.getAvailableSlots('trainer1', day)

      expect(slots).not.toContain('09:00')
      expect(slots).toContain('09:30')
    })

    it('con la grilla horaria de siempre la oferta no cambia', async () => {
      trainers.getById.mockResolvedValue({ ...john, availableSlots: ['09:00', '10:00', '11:00'] })
      bookings.getByDate.mockResolvedValue(many(10, { time: '10:00' }))

      const slots = await model.getAvailableSlots('trainer1', day)

      expect(slots).toEqual(['09:00', '11:00'])
    })
  })

  describe('duplicados del cliente', () => {
    it('no deja reservar 09:00 si ya tiene una a las 09:30', async () => {
      bookings.getByClient.mockResolvedValue([taken('mine', { clientId: 'client1', time: '09:30' })])

      await expect(model.createBooking(newBooking, now)).rejects.toThrow(BookingDuplicateError)
    })

    it('no deja reservar 09:30 si ya tiene una a las 09:00', async () => {
      bookings.getByClient.mockResolvedValue([taken('mine', { clientId: 'client1', time: '09:00' })])

      await expect(model.createBooking({ ...newBooking, time: '09:30' }, now)).rejects.toThrow(BookingDuplicateError)
    })

    it('deja reservar una hora después de terminar la anterior', async () => {
      bookings.getByClient.mockResolvedValue([taken('mine', { clientId: 'client1', time: '10:00' })])

      await expect(model.createBooking(newBooking, now)).resolves.toMatchObject({ id: 'new' })
    })

    it('no cuenta una reserva cancelada ni la de otro día', async () => {
      bookings.getByClient.mockResolvedValue([
        taken('c', { clientId: 'client1', time: '09:30', status: 'cancelled' }),
        taken('d', { clientId: 'client1', time: '09:30', date: new Date(2026, 10, 13) }),
      ])

      await expect(model.createBooking(newBooking, now)).resolves.toMatchObject({ id: 'new' })
    })
  })

  describe('ocupación que se muestra', () => {
    it('una reserva de 09:00 cuenta a las 09:30 y no a las 10:00', async () => {
      bookings.getByDate.mockResolvedValue([taken('a', { time: '09:00' })])

      expect(await model.getZoneOccupancy('gym', day, '09:00')).toBe(1)
      expect(await model.getZoneOccupancy('gym', day, '09:30')).toBe(1)
      expect(await model.getZoneOccupancy('gym', day, '10:00')).toBe(0)
    })

    it('cuenta una reserva dúo con sus dos cupos en la segunda media hora', async () => {
      bookings.getByDate.mockResolvedValue([taken('duo', { time: '09:00', isDuo: true })])

      expect(await model.getZoneOccupancy('gym', day, '09:30')).toBe(2)
    })

    it('el gabinete también se mide por solape', async () => {
      bookings.getByDate.mockResolvedValue([taken('g', { time: '09:00', zone: 'gabinete' })])

      expect(await model.getZoneOccupancy('gabinete', day, '09:30')).toBe(1)
      expect(await model.getZoneOccupancy('gabinete', day, '10:00')).toBe(0)
    })
  })

  describe('reprogramar', () => {
    const original: Booking = { ...taken('b1', { clientId: 'client1', time: '09:00' }), programId: 'p1' }
    const toHalfPast: RescheduleTarget = {
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: day,
      time: '09:30',
      zone: 'gym',
      startsAt: new Date(2026, 10, 12, 9, 30),
      clientTimezone: 'America/Lima',
    }

    beforeEach(() => {
      bookings.getById.mockResolvedValue(original)
      bookings.getByClient.mockResolvedValue([original])
      bookings.rescheduleWithProgram.mockImplementation(async (_id: string, _c: string, t: RescheduleTarget) => ({ ...original, ...t }))
    })

    it('mover una cita media hora no choca con ella misma', async () => {
      bookings.getByDate.mockResolvedValue([original])

      await expect(model.rescheduleBooking('b1', 'client1', toHalfPast, now)).resolves.toMatchObject({ time: '09:30' })
    })

    it('no deja mover a un horario que se solapa con otra cita del mismo cliente', async () => {
      const other = taken('b2', { clientId: 'client1', time: '10:00' })
      bookings.getByClient.mockResolvedValue([original, other])
      bookings.getByDate.mockResolvedValue([original, other])

      await expect(model.rescheduleBooking('b1', 'client1', toHalfPast, now)).rejects.toThrow(BookingDuplicateError)
    })

    it('respeta el aforo de la segunda media hora del destino', async () => {
      bookings.getByDate.mockResolvedValue([original, ...many(10, { trainerId: 'trainer2', time: '10:00' })])

      await expect(model.rescheduleBooking('b1', 'client1', toHalfPast, now)).rejects.toThrow(BookingCapacityError)
    })
  })
})
