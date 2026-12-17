import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BookingModel } from '@/core/models/BookingModel'
import { IDataService } from '@/core/repositories'
import { Booking, Program, RescheduleTarget, Trainer, WeeklyBusinessHours, ZoneType } from '@/core/types'
import {
  BookingOutsideBusinessHoursError,
  BookingPlanRequiredError,
  BookingAlreadyCancelledError,
  BookingCancellationNoticeError,
  BookingCapacityError,
  BookingDuplicateError,
  BookingNotFoundError,
  BookingRescheduleNoticeError,
  BookingValidationError,
} from '@/core/types/errors'
import { scheduleFrom } from '@/core/utils/businessHours'

// Mock del data service
const mockTrainerRepository = {
  getAll: vi.fn(),
  getById: vi.fn(),
  getByAuthUserId: vi.fn(),
  save: vi.fn(),
  saveSchedule: vi.fn(),
  getSchedule: vi.fn()
}

const mockBookingRepository = {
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
  delete: vi.fn()
}

const mockProgramRepository = {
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
  delete: vi.fn()
}

// Horario de atención: por defecto todos los días abiertos todo el día, para que las pruebas
// con fechas relativas a hoy no dependan del día de la semana
const ALL_DAY_OPEN: WeeklyBusinessHours = [0, 1, 2, 3, 4, 5, 6].map(weekday => ({
  weekday,
  isOpen: true,
  opensAt: '00:00',
  lastStartAt: '23:30',
}))

const mockBusinessHoursRepository = {
  getSchedule: vi.fn(),
  isAdmin: vi.fn(),
  countBookingsOutside: vi.fn(),
  save: vi.fn(),
  listChanges: vi.fn()
}

const mockDataService: IDataService = {
  clients: {
    getAll: vi.fn(),
    getById: vi.fn(),
    getByEmail: vi.fn(),
    save: vi.fn(),
    delete: vi.fn()
  },
  trainers: mockTrainerRepository,
  bookings: mockBookingRepository,
  programs: mockProgramRepository,
  businessHours: mockBusinessHoursRepository,
  settings: { getRequirePlan: vi.fn(), setRequirePlan: vi.fn(), getOnboardingGuideEnabled: vi.fn(), setOnboardingGuideEnabled: vi.fn() },
  initialize: vi.fn(),
  clear: vi.fn()
}

beforeEach(() => {
  mockBusinessHoursRepository.getSchedule.mockReset()
  mockBusinessHoursRepository.getSchedule.mockResolvedValue(scheduleFrom(ALL_DAY_OPEN))
})

describe('BookingModel', () => {
  let bookingModel: BookingModel

  beforeEach(() => {
    bookingModel = new BookingModel(mockDataService)
    vi.clearAllMocks()
  })

  describe('createBooking', () => {
    const mockTrainer: Trainer = {
      id: 'trainer1',
      userId: 'user1',
      name: 'John',
      availableSlots: ['09:00', '10:00', '11:00']
    }

    const validBookingData: Omit<Booking, 'id'> = {
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(Date.now() + 24 * 60 * 60 * 1000), // Tomorrow
      time: '09:00',
      duration: 60,
      zone: 'gym',
      status: 'confirmed'
    }

    beforeEach(() => {
      // Por defecto el cliente no tiene otras reservas
      mockBookingRepository.getByClient.mockResolvedValue([])
    })

    describe('duplicate bookings (same client, same date and time)', () => {
      const existingBooking = (overrides: Partial<Booking>): Booking => ({
        ...validBookingData,
        id: 'existing1',
        ...overrides
      })

      beforeEach(() => {
        mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
        mockTrainerRepository.getSchedule.mockResolvedValue(null)
        mockBookingRepository.getByDate.mockResolvedValue([])
        mockBookingRepository.createWithProgram.mockResolvedValue({ ...validBookingData, id: 'new1' })
      })

      it('rejects a second confirmed booking at the same date, time, trainer and zone', async () => {
        mockBookingRepository.getByClient.mockResolvedValue([existingBooking({})])

        await expect(bookingModel.createBooking(validBookingData)).rejects.toThrow(BookingDuplicateError)
        expect(mockBookingRepository.createWithProgram).not.toHaveBeenCalled()
      })

      it('rejects the same date and time with a different trainer', async () => {
        mockBookingRepository.getByClient.mockResolvedValue([
          existingBooking({ trainerId: 'trainer2', trainerName: 'Entrenador Ana' })
        ])

        await expect(bookingModel.createBooking(validBookingData)).rejects.toThrow(BookingDuplicateError)
      })

      it('rejects the same date and time in a different zone', async () => {
        mockBookingRepository.getByClient.mockResolvedValue([existingBooking({ zone: 'gabinete' })])

        await expect(bookingModel.createBooking(validBookingData)).rejects.toThrow(BookingDuplicateError)
      })

      it('uses a clear message for the user', async () => {
        mockBookingRepository.getByClient.mockResolvedValue([existingBooking({})])

        await expect(bookingModel.createBooking(validBookingData)).rejects.toThrow('Ya tienes una reserva en ese horario')
      })

      it('allows the same time on a different date', async () => {
        const otherDay = new Date(validBookingData.date.getTime() + 24 * 60 * 60 * 1000)
        mockBookingRepository.getByClient.mockResolvedValue([existingBooking({ date: otherDay })])

        await expect(bookingModel.createBooking(validBookingData)).resolves.toBeDefined()
      })

      it('allows a different time on the same date', async () => {
        mockBookingRepository.getByClient.mockResolvedValue([existingBooking({ time: '10:00' })])

        await expect(bookingModel.createBooking(validBookingData)).resolves.toBeDefined()
      })

      it('ignores cancelled bookings in the same slot', async () => {
        mockBookingRepository.getByClient.mockResolvedValue([existingBooking({ status: 'cancelled' })])

        await expect(bookingModel.createBooking(validBookingData)).resolves.toBeDefined()
      })
    })

    it('should create a booking successfully', async () => {
      const createdBooking = { ...validBookingData, id: 'generated-uuid' }
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])
      mockBookingRepository.createWithProgram.mockResolvedValue(createdBooking)

      const result = await bookingModel.createBooking(validBookingData)

      expect(result).toEqual(createdBooking)
      expect(result.id).toBeDefined()
      expect(mockBookingRepository.createWithProgram).toHaveBeenCalledWith(validBookingData, { requirePlan: false })
      expect(mockBookingRepository.save).not.toHaveBeenCalled()
    })

    it('asks the repository to require a usable plan when told to', async () => {
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])
      mockBookingRepository.createWithProgram.mockResolvedValue({ ...validBookingData, id: 'b9', programId: 'plan1' })

      await bookingModel.createBooking(validBookingData, new Date(), { requirePlan: true })

      expect(mockBookingRepository.createWithProgram).toHaveBeenCalledWith(validBookingData, { requirePlan: true })
    })

    it('lets the plan error through unchanged', async () => {
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])
      mockBookingRepository.createWithProgram.mockRejectedValue(new BookingPlanRequiredError('no_plan'))

      await expect(bookingModel.createBooking(validBookingData, new Date(), { requirePlan: true }))
        .rejects.toThrow('Necesitas un plan vigente para reservar. Consulta con tu entrenador.')
    })

    it('persists through the atomic operation that also takes the session from the plan', async () => {
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])
      mockBookingRepository.createWithProgram.mockResolvedValue({ ...validBookingData, id: 'b9', programId: 'plan1' })

      const result = await bookingModel.createBooking(validBookingData)

      expect(mockBookingRepository.createWithProgram).toHaveBeenCalledWith(validBookingData, { requirePlan: false })
      expect(mockBookingRepository.create).not.toHaveBeenCalled()
      expect(result.programId).toBe('plan1')
    })

    it('should not touch the program repository when creating a booking', async () => {
      const createdBooking = { ...validBookingData, id: 'generated-uuid' }
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])
      mockBookingRepository.createWithProgram.mockResolvedValue(createdBooking)

      await bookingModel.createBooking(validBookingData)

      expect(mockProgramRepository.getByClient).not.toHaveBeenCalled()
      expect(mockProgramRepository.save).not.toHaveBeenCalled()
    })

    it('should throw error for missing client', async () => {
      const invalidBooking = { ...validBookingData, clientId: '' }

      await expect(bookingModel.createBooking(invalidBooking)).rejects.toThrow('El cliente es requerido')
    })

    it('should throw BookingValidationError for missing client', async () => {
      const invalidBooking = { ...validBookingData, clientId: '' }

      await expect(bookingModel.createBooking(invalidBooking)).rejects.toThrow(BookingValidationError)
    })

    it('should throw error for duration less than 30 minutes', async () => {
      const invalidBooking = { ...validBookingData, duration: 29 }

      await expect(bookingModel.createBooking(invalidBooking)).rejects.toThrow('La duración mínima es 30 minutos')
    })

    it('should throw error for duration more than 180 minutes', async () => {
      const invalidBooking = { ...validBookingData, duration: 181 }

      await expect(bookingModel.createBooking(invalidBooking)).rejects.toThrow('La duración máxima es 180 minutos')
    })

    it('should throw error for past date', async () => {
      const invalidBooking = { ...validBookingData, date: new Date(Date.now() - 24 * 60 * 60 * 1000) } // Yesterday

      await expect(bookingModel.createBooking(invalidBooking)).rejects.toThrow('No se pueden hacer reservas en el pasado')
    })

    it('should throw BookingValidationError for past date', async () => {
      const invalidBooking = { ...validBookingData, date: new Date(Date.now() - 24 * 60 * 60 * 1000) } // Yesterday

      await expect(bookingModel.createBooking(invalidBooking)).rejects.toThrow(BookingValidationError)
    })

    describe('same-day bookings only for a time still in the future', () => {
      // Hoy a las 09:00 (hora local) es el horario reservado; `now` se inyecta para no depender del reloj real
      const today = new Date(2026, 10, 10)
      const sameDayBooking = { ...validBookingData, date: today, time: '09:00' }
      const at = (hours: number, minutes = 0) => new Date(2026, 10, 10, hours, minutes)

      beforeEach(() => {
        mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
        mockTrainerRepository.getSchedule.mockResolvedValue(null)
        mockBookingRepository.getByDate.mockResolvedValue([])
        mockBookingRepository.createWithProgram.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'generated-uuid' }))
      })

      it('allows a same-day booking whose time is later than now', async () => {
        await expect(bookingModel.createBooking(sameDayBooking, at(8, 0))).resolves.toMatchObject({ id: 'generated-uuid' })
      })

      it('allows a booking starting one minute from now', async () => {
        await expect(bookingModel.createBooking(sameDayBooking, at(8, 59))).resolves.toMatchObject({ id: 'generated-uuid' })
      })

      it('rejects a same-day booking whose time already passed', async () => {
        await expect(bookingModel.createBooking(sameDayBooking, at(10, 0))).rejects.toThrow(
          'No se pueden hacer reservas en el pasado'
        )
        expect(mockBookingRepository.createWithProgram).not.toHaveBeenCalled()
      })

      it('rejects a booking that starts exactly now', async () => {
        await expect(bookingModel.createBooking(sameDayBooking, at(9, 0))).rejects.toThrow(BookingValidationError)
      })

      it('uses the server-computed startsAt instead of the local date and time', async () => {
        const startsAt = new Date('2026-11-10T14:00:00.000Z')
        const withStartsAt = { ...sameDayBooking, startsAt }

        await expect(bookingModel.createBooking(withStartsAt, new Date('2026-11-10T13:59:00.000Z'))).resolves.toMatchObject({ id: 'generated-uuid' })
        await expect(bookingModel.createBooking(withStartsAt, new Date('2026-11-10T14:00:01.000Z'))).rejects.toThrow(
          'No se pueden hacer reservas en el pasado'
        )
      })
    })

    it('should throw error for unavailable time slot', async () => {
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])

      const invalidBooking = { ...validBookingData, time: '12:00' } // Not in available slots

      await expect(bookingModel.createBooking(invalidBooking)).rejects.toThrow('El horario seleccionado no está disponible')
    })

    it('should throw BookingCapacityError when gabinete zone is at capacity', async () => {
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)

      // Create 1 existing booking for gabinete zone (max capacity)
      const existingBookings: Booking[] = [{
        id: 'booking1',
        clientId: 'client1',
        trainerId: 'trainer1',
        trainerName: 'Entrenador John',
        date: validBookingData.date,
        time: '09:00',
        duration: 60,
        zone: 'gabinete',
        status: 'confirmed'
      }]
      
      mockBookingRepository.getByDate.mockResolvedValue(existingBookings)

      const gabineteBooking = { ...validBookingData, zone: 'gabinete' as ZoneType }

      await expect(bookingModel.createBooking(gabineteBooking)).rejects.toThrow(BookingCapacityError)
    })

    it('should throw BookingCapacityError only when the correct zone is full', async () => {
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)

      // Fill gym zone (maxCapacity = 10)
      const gymBookings: Booking[] = Array.from({ length: 10 }, (_, i): Booking => ({
        id: `booking${i}`,
        clientId: `client${i}`,
        trainerId: 'trainer1',
        trainerName: 'Entrenador John',
        date: validBookingData.date,
        time: '09:00',
        duration: 60,
        zone: 'gym',
        status: 'confirmed'
      }))

      // First call (checkAvailability): no bookings so slot is available
      mockBookingRepository.getByDate.mockResolvedValueOnce([])
      // Second call (validateCapacity): gym is full
      mockBookingRepository.getByDate.mockResolvedValue(gymBookings)

      await expect(bookingModel.createBooking(validBookingData)).rejects.toThrow(BookingCapacityError)
    })

    it('should not throw BookingCapacityError when only a different zone is full', async () => {
      const gabineteBooking = { ...validBookingData, zone: 'gabinete' as ZoneType }
      const createdBooking = { ...gabineteBooking, id: 'generated-uuid' }
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.createWithProgram.mockResolvedValue(createdBooking)

      // Fill gym zone (maxCapacity = 10) but leave gabinete empty
      const gymBookings: Booking[] = Array.from({ length: 10 }, (_, i): Booking => ({
        id: `booking${i}`,
        clientId: `client${i}`,
        trainerId: 'trainer1',
        trainerName: 'Entrenador John',
        date: validBookingData.date,
        time: '09:00',
        duration: 60,
        zone: 'gym',
        status: 'confirmed'
      }))

      // First call (checkAvailability): no bookings so slot is available
      mockBookingRepository.getByDate.mockResolvedValueOnce([])
      // Second call (validateCapacity): gym is full but gabinete has none
      mockBookingRepository.getByDate.mockResolvedValue(gymBookings)

      // Booking gabinete should succeed — gym is full but gabinete is not
      const result = await bookingModel.createBooking(gabineteBooking)

      expect(result).toMatchObject(gabineteBooking)
    })

    it('should throw BookingCapacityError when zone is full and existing booking has a different Date instance with same value', async () => {
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)

      // Different Date object, same calendar day — exposes the b.date === booking.date reference bug
      const bookingDate = new Date(validBookingData.date.getTime())
      const differentInstanceSameDay = new Date(validBookingData.date.getTime())

      const existingBookings: Booking[] = [{
        id: 'booking1',
        clientId: 'client2',
        trainerId: 'trainer1',
        trainerName: 'Entrenador John',
        date: differentInstanceSameDay,
        time: '09:00',
        duration: 60,
        zone: 'gabinete',
        status: 'confirmed'
      }]

      mockBookingRepository.getByDate.mockResolvedValueOnce([]) // checkAvailability
      mockBookingRepository.getByDate.mockResolvedValue(existingBookings) // validateCapacity

      const gabineteBooking = { ...validBookingData, date: bookingDate, zone: 'gabinete' as ZoneType }

      await expect(bookingModel.createBooking(gabineteBooking)).rejects.toThrow(BookingCapacityError)
    })

    it('should throw BookingValidationError (not generic Error) when time slot is unavailable', async () => {
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])

      const invalidBooking = { ...validBookingData, time: '12:00' } // not in available slots

      await expect(bookingModel.createBooking(invalidBooking)).rejects.toThrow(BookingValidationError)
    })
  })

  describe('getTrainers', () => {
    it('should return all trainers', async () => {
      const mockTrainers: Trainer[] = [
        { id: 'trainer1', userId: 'user1', name: 'John', availableSlots: ['09:00', '10:00'] },
        { id: 'trainer2', userId: 'user2', name: 'Jane', availableSlots: ['11:00', '12:00'] }
      ]

      mockTrainerRepository.getAll.mockResolvedValue(mockTrainers)

      const result = await bookingModel.getTrainers()

      expect(result).toEqual(mockTrainers)
      expect(mockTrainerRepository.getAll).toHaveBeenCalledOnce()
    })
  })

  describe('getTrainerById', () => {
    it('should return trainer when found', async () => {
      const mockTrainer: Trainer = {
        id: 'trainer1',
        userId: 'user1',
        name: 'John',
        availableSlots: ['09:00', '10:00']
      }

      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)

      const result = await bookingModel.getTrainerById('trainer1')

      expect(result).toEqual(mockTrainer)
      expect(mockTrainerRepository.getById).toHaveBeenCalledWith('trainer1')
    })

    it('should return null when trainer not found', async () => {
      mockTrainerRepository.getById.mockResolvedValue(null)

      const result = await bookingModel.getTrainerById('nonexistent')

      expect(result).toBeNull()
      expect(mockTrainerRepository.getById).toHaveBeenCalledWith('nonexistent')
    })
  })

  describe('getBookingsByDate', () => {
    it('should return bookings for specific date', async () => {
      const date = new Date('2024-01-15')
      const mockBookings: Booking[] = [
        {
          id: 'booking1',
          clientId: 'client1',
          trainerId: 'trainer1',
          trainerName: 'Entrenador John',
          date,
          time: '09:00',
          duration: 60,
          zone: 'gym',
          status: 'confirmed'
        }
      ]

      mockBookingRepository.getByDate.mockResolvedValue(mockBookings)

      const result = await bookingModel.getBookingsByDate(date)

      expect(result).toEqual(mockBookings)
      expect(mockBookingRepository.getByDate).toHaveBeenCalledWith(date)
    })
  })

  describe('getAvailableSlots', () => {
    const mockTrainer: Trainer = {
      id: 'trainer1',
      userId: 'user1',
      name: 'John',
      availableSlots: ['09:00', '10:00', '11:00']
    }

    it('should return available slots when no schedule is set', async () => {
      const date = new Date('2024-01-15') // Monday
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])

      const result = await bookingModel.getAvailableSlots('trainer1', date)

      expect(result).toEqual(['09:00', '10:00', '11:00'])
    })

    describe('hiding slots that already passed (same day)', () => {
      const today = new Date(2026, 10, 10) // martes
      const tomorrow = new Date(2026, 10, 11)

      beforeEach(() => {
        mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
        mockTrainerRepository.getSchedule.mockResolvedValue(null)
        mockBookingRepository.getByDate.mockResolvedValue([])
      })

      it('removes today\'s slots that start at or before now', async () => {
        const now = new Date(2026, 10, 10, 10, 0)

        const result = await bookingModel.getAvailableSlots('trainer1', today, now)

        expect(result).toEqual(['11:00'])
      })

      it('keeps every slot for a future day', async () => {
        const now = new Date(2026, 10, 10, 23, 0)

        const result = await bookingModel.getAvailableSlots('trainer1', tomorrow, now)

        expect(result).toEqual(['09:00', '10:00', '11:00'])
      })

      it('returns nothing for today once every slot has passed', async () => {
        const result = await bookingModel.getAvailableSlots('trainer1', today, new Date(2026, 10, 10, 20, 0))

        expect(result).toEqual([])
      })

      it('does not filter by time when no clock is given', async () => {
        const result = await bookingModel.getAvailableSlots('trainer1', today)

        expect(result).toEqual(['09:00', '10:00', '11:00'])
      })
    })

    it('should return empty array when trainer not found', async () => {
      mockTrainerRepository.getById.mockResolvedValue(null)

      const result = await bookingModel.getAvailableSlots('nonexistent', new Date())

      expect(result).toEqual([])
    })

    it('should filter out slots at capacity', async () => {
      const date = new Date('2024-01-15') // Monday
      mockTrainerRepository.getById.mockResolvedValue(mockTrainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      
      // Create 10 bookings for 09:00 slot (at capacity)
      const existingBookings: Booking[] = Array.from({ length: 10 }, (_, i): Booking => ({
        id: `booking${i}`,
        clientId: `client${i}`,
        trainerId: 'trainer1',
        trainerName: 'Entrenador John',
        date,
        time: '09:00',
        duration: 60,
        zone: 'gym',
        status: 'confirmed'
      }))
      
      mockBookingRepository.getByDate.mockResolvedValue(existingBookings)

      const result = await bookingModel.getAvailableSlots('trainer1', date)

      expect(result).toEqual(['10:00', '11:00']) // 09:00 should be filtered out
    })
  })

  describe('getZoneOccupancy', () => {
    const date = new Date('2024-01-15')
    const time = '09:00'

    it('should return gym occupancy for specific trainer', async () => {
      const existingBookings: Booking[] = [
        {
          id: 'booking1',
          clientId: 'client1',
          trainerId: 'trainer1',
          trainerName: 'Entrenador John',
          date,
          time,
          duration: 60,
          zone: 'gym',
          status: 'confirmed'
        },
        {
          id: 'booking2',
          clientId: 'client2',
          trainerId: 'trainer2',
          trainerName: 'Entrenador Jane',
          date,
          time,
          duration: 60,
          zone: 'gym',
          status: 'confirmed'
        }
      ]

      mockBookingRepository.getByDate.mockResolvedValue(existingBookings)

      const result = await bookingModel.getZoneOccupancy('gym', date, time, 'trainer1')

      expect(result).toBe(1) // Only trainer1's booking counts
    })

    it('should return global gabinete occupancy', async () => {
      const existingBookings: Booking[] = [
        {
          id: 'booking1',
          clientId: 'client1',
          trainerId: 'trainer1',
          trainerName: 'Entrenador John',
          date,
          time,
          duration: 60,
          zone: 'gabinete',
          status: 'confirmed'
        },
        {
          id: 'booking2',
          clientId: 'client2',
          trainerId: 'trainer2',
          trainerName: 'Entrenador Jane',
          date,
          time,
          duration: 60,
          zone: 'gabinete',
          status: 'confirmed'
        }
      ]

      mockBookingRepository.getByDate.mockResolvedValue(existingBookings)

      const result = await bookingModel.getZoneOccupancy('gabinete', date, time)

      expect(result).toBe(2) // All gabinete bookings count
    })
  })

  describe('getAllZonesOccupancy', () => {
    const date = new Date('2024-01-15')
    const time = '09:00'

    it('should return occupancy for all zones', async () => {
      const existingBookings: Booking[] = [
        {
          id: 'booking1',
          clientId: 'client1',
          trainerId: 'trainer1',
          trainerName: 'Entrenador John',
          date,
          time,
          duration: 60,
          zone: 'gym',
          status: 'confirmed'
        },
        {
          id: 'booking2',
          clientId: 'client2',
          trainerId: 'trainer2',
          trainerName: 'Entrenador Jane',
          date,
          time,
          duration: 60,
          zone: 'gabinete',
          status: 'confirmed'
        }
      ]

      mockBookingRepository.getByDate.mockResolvedValue(existingBookings)

      const result = await bookingModel.getAllZonesOccupancy(date, time)

      expect(result).toEqual({
        gym: 1,
        gabinete: 1
      })
    })
  })

  describe('getClientAppointments', () => {
    const now = new Date(2026, 10, 10, 9, 30) // 10-nov-2026 09:30 local

    const makeBooking = (overrides: Partial<Booking>): Booking => ({
      id: 'b',
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 10),
      time: '09:00',
      duration: 60,
      zone: 'gym',
      status: 'confirmed',
      ...overrides
    })

    it('rejects an empty client id with a domain error', async () => {
      await expect(bookingModel.getClientAppointments('  ', now)).rejects.toThrow(
        BookingValidationError
      )
      expect(mockBookingRepository.getByClient).not.toHaveBeenCalled()
    })

    it('queries bookings only for the given client', async () => {
      mockBookingRepository.getByClient.mockResolvedValue([])

      await bookingModel.getClientAppointments('client1', now)

      expect(mockBookingRepository.getByClient).toHaveBeenCalledWith('client1')
    })

    it('returns empty lists when the client has no bookings', async () => {
      mockBookingRepository.getByClient.mockResolvedValue([])

      const result = await bookingModel.getClientAppointments('client1', now)

      expect(result).toEqual({ upcoming: [], past: [] })
    })

    it('keeps an in-progress booking as upcoming', async () => {
      const inProgress = makeBooking({ id: 'in-progress', time: '09:00', duration: 60 })
      mockBookingRepository.getByClient.mockResolvedValue([inProgress])

      const result = await bookingModel.getClientAppointments('client1', now)

      expect(result.upcoming).toEqual([inProgress])
      expect(result.past).toEqual([])
    })

    it('moves a booking to history exactly when it ends', async () => {
      const endsNow = makeBooking({ id: 'ends-now', time: '08:30', duration: 60 })
      const endsLater = makeBooking({ id: 'ends-later', time: '08:31', duration: 60 })
      mockBookingRepository.getByClient.mockResolvedValue([endsNow, endsLater])

      const result = await bookingModel.getClientAppointments('client1', now)

      expect(result.past).toEqual([endsNow])
      expect(result.upcoming).toEqual([endsLater])
    })

    it('sends cancelled bookings to history even if they are in the future', async () => {
      const cancelledFuture = makeBooking({
        id: 'cancelled-future',
        date: new Date(2026, 10, 20),
        status: 'cancelled'
      })
      mockBookingRepository.getByClient.mockResolvedValue([cancelledFuture])

      const result = await bookingModel.getClientAppointments('client1', now)

      expect(result.upcoming).toEqual([])
      expect(result.past).toEqual([cancelledFuture])
    })

    it('sorts upcoming ascending and history descending', async () => {
      const laterUpcoming = makeBooking({ id: 'later', date: new Date(2026, 10, 12), time: '10:00' })
      const soonerUpcoming = makeBooking({ id: 'sooner', date: new Date(2026, 10, 11), time: '18:00' })
      const olderPast = makeBooking({ id: 'older', date: new Date(2026, 10, 1), time: '09:00' })
      const newerPast = makeBooking({ id: 'newer', date: new Date(2026, 10, 5), time: '09:00' })
      mockBookingRepository.getByClient.mockResolvedValue([
        laterUpcoming,
        olderPast,
        soonerUpcoming,
        newerPast
      ])

      const result = await bookingModel.getClientAppointments('client1', now)

      expect(result.upcoming.map(b => b.id)).toEqual(['sooner', 'later'])
      expect(result.past.map(b => b.id)).toEqual(['newer', 'older'])
    })
  })

  describe('canCancel', () => {
    const base: Booking = {
      id: 'b1',
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 10),
      time: '10:00',
      duration: 60,
      zone: 'gym',
      status: 'confirmed',
    }

    it('allows a gym booking with exactly 60 minutes of notice', () => {
      expect(bookingModel.canCancel(base, new Date(2026, 10, 10, 9, 0))).toBe(true)
    })

    it('rejects a gym booking with less than 60 minutes of notice', () => {
      expect(bookingModel.canCancel(base, new Date(2026, 10, 10, 9, 1))).toBe(false)
    })

    it('allows a gabinete booking with exactly 24 hours of notice', () => {
      const gabinete: Booking = { ...base, zone: 'gabinete' }
      expect(bookingModel.canCancel(gabinete, new Date(2026, 10, 9, 10, 0))).toBe(true)
    })

    it('rejects a gabinete booking with 23 hours of notice', () => {
      const gabinete: Booking = { ...base, zone: 'gabinete' }
      expect(bookingModel.canCancel(gabinete, new Date(2026, 10, 9, 11, 0))).toBe(false)
    })

    it('uses startsAt (UTC instant) when present instead of date + time', () => {
      const withStartsAt: Booking = { ...base, startsAt: new Date('2026-11-10T14:00:00.000Z') }
      expect(bookingModel.canCancel(withStartsAt, new Date('2026-11-10T13:00:00.000Z'))).toBe(true)
      expect(bookingModel.canCancel(withStartsAt, new Date('2026-11-10T13:00:01.000Z'))).toBe(false)
    })

    it('rejects cancelled bookings and bookings that already ended', () => {
      const now = new Date(2026, 10, 1, 9, 0)
      expect(bookingModel.canCancel({ ...base, status: 'cancelled' }, now)).toBe(false)
      expect(bookingModel.canCancel(base, new Date(2026, 10, 10, 12, 0))).toBe(false)
    })
  })

  describe('cancelBooking', () => {
    const now = new Date(2026, 10, 10, 6, 0)
    const confirmed: Booking = {
      id: 'b1',
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 10),
      time: '10:00',
      duration: 60,
      zone: 'gym',
      status: 'confirmed',
      programId: 'program1',
    }

    it('cancels a confirmed booking with enough notice and returns it as cancelled', async () => {
      mockBookingRepository.getById.mockResolvedValue(confirmed)
      mockBookingRepository.cancelWithProgram.mockResolvedValue({ ...confirmed, status: 'cancelled' })

      const result = await bookingModel.cancelBooking('b1', 'client1', now)

      expect(mockBookingRepository.cancelWithProgram).toHaveBeenCalledWith('b1', 'client1')
      expect(mockBookingRepository.cancelIfConfirmed).not.toHaveBeenCalled()
      expect(result).toEqual({ ...confirmed, status: 'cancelled' })
      expect(mockBookingRepository.update).not.toHaveBeenCalled()
    })

    it('throws BookingNotFoundError when the booking does not exist', async () => {
      mockBookingRepository.getById.mockResolvedValue(null)

      await expect(bookingModel.cancelBooking('missing', 'client1', now)).rejects.toThrow(BookingNotFoundError)
      expect(mockBookingRepository.cancelWithProgram).not.toHaveBeenCalled()
    })

    it('throws BookingNotFoundError (not a permission error) for another client\'s booking', async () => {
      mockBookingRepository.getById.mockResolvedValue({ ...confirmed, clientId: 'someone-else' })

      await expect(bookingModel.cancelBooking('b1', 'client1', now)).rejects.toThrow(BookingNotFoundError)
      expect(mockBookingRepository.cancelWithProgram).not.toHaveBeenCalled()
    })

    it('requires a client id', async () => {
      await expect(bookingModel.cancelBooking('b1', ' ', now)).rejects.toThrow(BookingValidationError)
    })

    it('throws BookingAlreadyCancelledError when the booking is already cancelled', async () => {
      mockBookingRepository.getById.mockResolvedValue({ ...confirmed, status: 'cancelled' })

      await expect(bookingModel.cancelBooking('b1', 'client1', now)).rejects.toThrow(BookingAlreadyCancelledError)
    })

    it('throws BookingValidationError when the booking already ended', async () => {
      mockBookingRepository.getById.mockResolvedValue(confirmed)

      await expect(
        bookingModel.cancelBooking('b1', 'client1', new Date(2026, 10, 10, 12, 0))
      ).rejects.toThrow(BookingValidationError)
      expect(mockBookingRepository.cancelWithProgram).not.toHaveBeenCalled()
    })

    it('throws BookingCancellationNoticeError for a gym booking starting in 30 minutes', async () => {
      mockBookingRepository.getById.mockResolvedValue(confirmed)

      const error = await bookingModel
        .cancelBooking('b1', 'client1', new Date(2026, 10, 10, 9, 30))
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(BookingCancellationNoticeError)
      expect((error as BookingCancellationNoticeError).minNoticeMinutes).toBe(60)
      expect(mockBookingRepository.cancelWithProgram).not.toHaveBeenCalled()
    })

    it('throws BookingCancellationNoticeError for a gabinete booking starting in 23 hours', async () => {
      mockBookingRepository.getById.mockResolvedValue({ ...confirmed, zone: 'gabinete' })

      const error = await bookingModel
        .cancelBooking('b1', 'client1', new Date(2026, 10, 9, 11, 0))
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(BookingCancellationNoticeError)
      expect((error as BookingCancellationNoticeError).minNoticeMinutes).toBe(1440)
    })

    it('throws BookingAlreadyCancelledError when another request cancelled it first (race)', async () => {
      mockBookingRepository.getById.mockResolvedValue(confirmed)
      mockBookingRepository.cancelWithProgram.mockResolvedValue(null)

      await expect(bookingModel.cancelBooking('b1', 'client1', now)).rejects.toThrow(BookingAlreadyCancelledError)
    })
  })

  describe('canReschedule', () => {
    const base: Booking = {
      id: 'b1',
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 10),
      time: '10:00',
      duration: 60,
      zone: 'gym',
      status: 'confirmed',
    }

    it('follows the same notice rule as cancelling: exactly 60 minutes in gym is allowed', () => {
      expect(bookingModel.canReschedule(base, new Date(2026, 10, 10, 9, 0))).toBe(true)
      expect(bookingModel.canReschedule(base, new Date(2026, 10, 10, 9, 1))).toBe(false)
    })

    it('requires 24 hours in gabinete', () => {
      const gabinete: Booking = { ...base, zone: 'gabinete' }
      expect(bookingModel.canReschedule(gabinete, new Date(2026, 10, 9, 10, 0))).toBe(true)
      expect(bookingModel.canReschedule(gabinete, new Date(2026, 10, 9, 11, 0))).toBe(false)
    })

    it('rejects cancelled bookings and bookings that already ended', () => {
      expect(bookingModel.canReschedule({ ...base, status: 'cancelled' }, new Date(2026, 10, 1, 9, 0))).toBe(false)
      expect(bookingModel.canReschedule(base, new Date(2026, 10, 10, 12, 0))).toBe(false)
    })
  })

  describe('rescheduleBooking', () => {
    const now = new Date(2026, 10, 10, 6, 0)
    const john: Trainer = { id: 'trainer1', userId: 'u1', name: 'John', availableSlots: ['09:00', '10:00', '11:00'] }
    const ana: Trainer = { id: 'trainer2', userId: 'u2', name: 'Ana', availableSlots: ['09:00', '10:00', '11:00'] }

    const original: Booking = {
      id: 'b1',
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 10),
      time: '10:00',
      duration: 60,
      zone: 'gym',
      status: 'confirmed',
      programId: 'program1',
    }

    const target: RescheduleTarget = {
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 12),
      time: '09:00',
      zone: 'gym',
      startsAt: new Date(2026, 10, 12, 9, 0),
      clientTimezone: 'America/Lima',
    }

    const otherBooking = (overrides: Partial<Booking>): Booking => ({ ...original, id: 'other', clientId: 'client2', ...overrides })

    beforeEach(() => {
      mockBookingRepository.getById.mockResolvedValue(original)
      mockBookingRepository.getByClient.mockResolvedValue([original])
      mockBookingRepository.getByDate.mockResolvedValue([])
      mockBookingRepository.rescheduleWithProgram.mockImplementation(async (_id: string, _client: string, t: RescheduleTarget) => ({ ...original, ...t }))
      mockTrainerRepository.getById.mockImplementation(async (id: string) => (id === 'trainer2' ? ana : john))
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
    })

    it('moves a confirmed booking atomically and keeps its program', async () => {
      const result = await bookingModel.rescheduleBooking('b1', 'client1', target, now)

      expect(mockBookingRepository.rescheduleWithProgram).toHaveBeenCalledWith('b1', 'client1', target, { requirePlan: false })
      expect(result).toMatchObject({
        id: 'b1',
        status: 'confirmed',
        programId: 'program1',
        trainerId: 'trainer1',
        time: '09:00',
        zone: 'gym',
        clientTimezone: 'America/Lima',
      })
      expect(result.date).toEqual(target.date)
      expect(result.startsAt).toEqual(target.startsAt)
      expect(mockBookingRepository.update).not.toHaveBeenCalled()
      expect(mockBookingRepository.createWithProgram).not.toHaveBeenCalled()
      expect(mockBookingRepository.cancelIfConfirmed).not.toHaveBeenCalled()
    })

    it('requires a client id', async () => {
      await expect(bookingModel.rescheduleBooking('b1', ' ', target, now)).rejects.toThrow(BookingValidationError)
    })

    it('throws BookingNotFoundError when the booking does not exist', async () => {
      mockBookingRepository.getById.mockResolvedValue(null)

      await expect(bookingModel.rescheduleBooking('missing', 'client1', target, now)).rejects.toThrow(BookingNotFoundError)
      expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
    })

    it('throws BookingNotFoundError (not a permission error) for another client\'s booking', async () => {
      mockBookingRepository.getById.mockResolvedValue({ ...original, clientId: 'someone-else' })

      await expect(bookingModel.rescheduleBooking('b1', 'client1', target, now)).rejects.toThrow(BookingNotFoundError)
      expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
    })

    it('throws BookingAlreadyCancelledError when the booking is cancelled', async () => {
      mockBookingRepository.getById.mockResolvedValue({ ...original, status: 'cancelled' })

      await expect(bookingModel.rescheduleBooking('b1', 'client1', target, now)).rejects.toThrow(BookingAlreadyCancelledError)
      expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
    })

    it('throws BookingValidationError when the booking already ended', async () => {
      await expect(
        bookingModel.rescheduleBooking('b1', 'client1', target, new Date(2026, 10, 10, 12, 0))
      ).rejects.toThrow(BookingValidationError)
      expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
    })

    describe('minimum notice (measured against the original booking)', () => {
      it('allows a gym booking with exactly 60 minutes of notice', async () => {
        await expect(
          bookingModel.rescheduleBooking('b1', 'client1', target, new Date(2026, 10, 10, 9, 0))
        ).resolves.toMatchObject({ id: 'b1' })
      })

      it('throws BookingRescheduleNoticeError for a gym booking starting in 30 minutes', async () => {
        const error = await bookingModel
          .rescheduleBooking('b1', 'client1', target, new Date(2026, 10, 10, 9, 30))
          .catch((e: unknown) => e)

        expect(error).toBeInstanceOf(BookingRescheduleNoticeError)
        expect((error as BookingRescheduleNoticeError).minNoticeMinutes).toBe(60)
        expect((error as BookingRescheduleNoticeError).message).toContain('reprogramar')
        expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
      })

      it('throws BookingRescheduleNoticeError for a gabinete booking starting in 23 hours', async () => {
        mockBookingRepository.getById.mockResolvedValue({ ...original, zone: 'gabinete' })

        const error = await bookingModel
          .rescheduleBooking('b1', 'client1', target, new Date(2026, 10, 9, 11, 0))
          .catch((e: unknown) => e)

        expect(error).toBeInstanceOf(BookingRescheduleNoticeError)
        expect((error as BookingRescheduleNoticeError).minNoticeMinutes).toBe(1440)
      })

      it('does not ask for notice on the new slot: a gym booking can move into gabinete a few hours ahead', async () => {
        const toGabinete: RescheduleTarget = { ...target, zone: 'gabinete', date: new Date(2026, 10, 10), time: '11:00', startsAt: new Date(2026, 10, 10, 11, 0) }

        await expect(bookingModel.rescheduleBooking('b1', 'client1', toGabinete, now)).resolves.toMatchObject({ zone: 'gabinete' })
      })
    })

    describe('destination', () => {
      it('rejects a destination that is not in the future', async () => {
        const past: RescheduleTarget = { ...target, date: new Date(2026, 10, 10), time: '09:00', startsAt: new Date(2026, 10, 10, 5, 0) }

        await expect(bookingModel.rescheduleBooking('b1', 'client1', past, now)).rejects.toThrow(BookingValidationError)
        expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
      })

      it('rejects moving to the same date, time, trainer and zone', async () => {
        const same: RescheduleTarget = { ...target, date: new Date(2026, 10, 10), time: '10:00', startsAt: new Date(2026, 10, 10, 10, 0) }

        await expect(bookingModel.rescheduleBooking('b1', 'client1', same, now)).rejects.toThrow('Elige un horario distinto al actual')
        expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
      })

      it('rejects a time the trainer does not offer', async () => {
        const unavailable: RescheduleTarget = { ...target, time: '08:00', startsAt: new Date(2026, 10, 12, 8, 0) }

        await expect(bookingModel.rescheduleBooking('b1', 'client1', unavailable, now)).rejects.toThrow('El horario seleccionado no está disponible')
      })

      it('throws BookingCapacityError when the destination zone is full', async () => {
        const toGabinete: RescheduleTarget = { ...target, zone: 'gabinete' }
        mockBookingRepository.getByDate.mockResolvedValue([otherBooking({ date: target.date, time: '09:00', zone: 'gabinete' })])

        await expect(bookingModel.rescheduleBooking('b1', 'client1', toGabinete, now)).rejects.toThrow(BookingCapacityError)
        expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
      })

      it('throws BookingDuplicateError when the client already has another booking at that date and time', async () => {
        mockBookingRepository.getByClient.mockResolvedValue([
          original,
          otherBooking({ clientId: 'client1', date: target.date, time: '09:00', trainerId: 'trainer2' }),
        ])

        await expect(bookingModel.rescheduleBooking('b1', 'client1', target, now)).rejects.toThrow(BookingDuplicateError)
        expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
      })

      it('ignores cancelled bookings of the client at the destination', async () => {
        mockBookingRepository.getByClient.mockResolvedValue([
          original,
          otherBooking({ clientId: 'client1', date: target.date, time: '09:00', status: 'cancelled' }),
        ])

        await expect(bookingModel.rescheduleBooking('b1', 'client1', target, now)).resolves.toMatchObject({ id: 'b1' })
      })
    })

    describe('the booking being moved does not collide with itself', () => {
      it('allows changing only the zone at the same date and time (no false duplicate)', async () => {
        const sameSlotOtherZone: RescheduleTarget = {
          ...target,
          date: new Date(2026, 10, 10),
          time: '10:00',
          zone: 'gabinete',
          startsAt: new Date(2026, 10, 10, 10, 0),
        }
        mockBookingRepository.getByDate.mockResolvedValue([original])

        const result = await bookingModel.rescheduleBooking('b1', 'client1', sameSlotOtherZone, now)

        expect(result.zone).toBe('gabinete')
        expect(mockBookingRepository.rescheduleWithProgram).toHaveBeenCalledWith('b1', 'client1', sameSlotOtherZone, { requirePlan: false })
      })

      it('does not count the moved booking toward the zone capacity of the destination', async () => {
        const toAna: RescheduleTarget = {
          ...target,
          trainerId: 'trainer2',
          trainerName: 'Entrenador Ana',
          date: new Date(2026, 10, 10),
          time: '10:00',
          startsAt: new Date(2026, 10, 10, 10, 0),
        }
        // 10 reservas de gym a las 10:00: 9 de otros clientes y la propia (límite: 10)
        const nine = Array.from({ length: 9 }, (_, i) => otherBooking({ id: `o${i}`, trainerId: 'trainer2' }))
        mockBookingRepository.getByDate.mockResolvedValue([...nine, original])

        await expect(bookingModel.rescheduleBooking('b1', 'client1', toAna, now)).resolves.toMatchObject({ trainerId: 'trainer2' })
      })

      it('still rejects when the destination is full without counting the moved booking', async () => {
        const toAna: RescheduleTarget = {
          ...target,
          trainerId: 'trainer2',
          trainerName: 'Entrenador Ana',
          date: new Date(2026, 10, 10),
          time: '10:00',
          startsAt: new Date(2026, 10, 10, 10, 0),
        }
        const ten = Array.from({ length: 10 }, (_, i) => otherBooking({ id: `o${i}`, trainerId: 'trainer2' }))
        mockBookingRepository.getByDate.mockResolvedValue([...ten, original])

        await expect(bookingModel.rescheduleBooking('b1', 'client1', toAna, now)).rejects.toThrow()
        expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
      })
    })

    it('throws BookingAlreadyCancelledError when another request cancelled it first (race)', async () => {
      mockBookingRepository.rescheduleWithProgram.mockResolvedValue(null)

      await expect(bookingModel.rescheduleBooking('b1', 'client1', target, now)).rejects.toThrow(BookingAlreadyCancelledError)
    })

    it('asks the repository to require a usable plan when told to', async () => {
      await bookingModel.rescheduleBooking('b1', 'client1', target, now, { requirePlan: true })

      expect(mockBookingRepository.rescheduleWithProgram).toHaveBeenCalledWith('b1', 'client1', target, { requirePlan: true })
    })

    it('returns the booking as the repository left it', async () => {
      mockBookingRepository.rescheduleWithProgram.mockResolvedValue({ ...original, ...target, programId: 'program9' })

      const result = await bookingModel.rescheduleBooking('b1', 'client1', target, now)

      expect(result.programId).toBe('program9')
    })

    it('lets the plan error through unchanged', async () => {
      mockBookingRepository.rescheduleWithProgram.mockRejectedValue(new BookingPlanRequiredError('out_of_range', { start: '2026-11-01', end: '2026-11-30' }))

      await expect(bookingModel.rescheduleBooking('b1', 'client1', target, now, { requirePlan: true })).rejects.toThrow(BookingPlanRequiredError)
    })
  })

  describe('createBooking with client timezone', () => {
    const trainer: Trainer = { id: 'trainer1', userId: 'user1', name: 'John', availableSlots: ['09:00', '21:30'] }
    const data: Omit<Booking, 'id'> = {
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 10),
      time: '21:30',
      duration: 60,
      zone: 'gym',
      status: 'confirmed',
      clientTimezone: 'America/Lima',
    }

    beforeEach(() => {
      mockTrainerRepository.getById.mockResolvedValue(trainer)
      mockTrainerRepository.getSchedule.mockResolvedValue(null)
      mockBookingRepository.getByDate.mockResolvedValue([])
      mockBookingRepository.createWithProgram.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'new' }))
    })

    it('treats the client\'s calendar day as today even when the server is already on the next UTC day', async () => {
      // 2026-11-11T02:00Z son las 21:00 del 10 de noviembre en Lima; las 21:30 de Lima todavía son futuro
      const serverNow = new Date('2026-11-11T02:00:00.000Z')

      await expect(bookingModel.createBooking(data, serverNow)).resolves.toMatchObject({ id: 'new' })
    })

    it('rejects a same-day slot that already passed in the client\'s zone', async () => {
      // 09:00 en Lima del 10 de noviembre ya pasó a las 21:00 de Lima (02:00Z del día siguiente)
      const serverNow = new Date('2026-11-11T02:00:00.000Z')

      await expect(bookingModel.createBooking({ ...data, time: '09:00' }, serverNow)).rejects.toThrow(
        'No se pueden hacer reservas en el pasado'
      )
    })

    it('rejects a date that is already past in the client\'s zone', async () => {
      const serverNow = new Date('2026-11-11T06:00:00.000Z') // 11 nov 01:00 en Lima

      await expect(bookingModel.createBooking(data, serverNow)).rejects.toThrow(
        'No se pueden hacer reservas en el pasado'
      )
    })
  })

  describe('attachProgram', () => {
    it('records the program a booking consumed its session from', async () => {
      mockBookingRepository.update.mockResolvedValue(undefined)

      await bookingModel.attachProgram('b1', 'program1')

      expect(mockBookingRepository.update).toHaveBeenCalledWith('b1', { programId: 'program1' })
    })
  })
})

describe('BookingModel: plan dúo ocupa 2 cupos en el gym (hito 5)', () => {
  let bookingModel: BookingModel
  const now = new Date(2026, 10, 10, 6, 0)
  const day = new Date(2026, 10, 12)
  const john: Trainer = { id: 'trainer1', userId: 'u1', name: 'John', availableSlots: ['09:00', '10:00'] }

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

  // 8 reservas personales y 1 dúo: 10 cupos
  const fullWithDuo = [...Array.from({ length: 8 }, (_, i) => taken(`b${i}`)), taken('duo', { isDuo: true })]
  // 7 personales y 1 dúo: 9 cupos, queda 1
  const oneSeatLeft = [...Array.from({ length: 7 }, (_, i) => taken(`b${i}`)), taken('duo', { isDuo: true })]

  const duoPlan: Program = {
    id: 'duo-plan',
    name: 'Mensual dúo · 12 sesiones',
    description: '',
    trainerId: 'trainer1',
    clientIds: ['client1'],
    startDate: null,
    endDate: null,
    totalSessions: 12,
    usedSessions: 0,
    status: 'pending',
    planType: 'monthly',
    durationMonths: 1,
    durationDays: null,
    autoDates: true,
    isDuo: true,
    companionName: 'Ana',
  }
  const personalPlan: Program = { ...duoPlan, id: 'personal-plan', name: 'Mensual · 12 sesiones', isDuo: undefined, companionName: undefined }

  beforeEach(() => {
    bookingModel = new BookingModel(mockDataService)
    vi.clearAllMocks()
    mockTrainerRepository.getById.mockResolvedValue(john)
    mockTrainerRepository.getSchedule.mockResolvedValue(null)
    mockBookingRepository.getByClient.mockResolvedValue([])
    mockBookingRepository.createWithProgram.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'new' }))
    mockProgramRepository.getByClient.mockResolvedValue([])
  })

  it('una reserva dúo cuenta 2 en la ocupación del gym', async () => {
    mockBookingRepository.getByDate.mockResolvedValue([taken('a'), taken('duo', { isDuo: true })])

    expect(await bookingModel.getZoneOccupancy('gym', day, '09:00')).toBe(3)
    expect(await bookingModel.getZoneOccupancy('gym', day, '09:00', 'trainer1')).toBe(3)
  })

  it('el horario se llena con 10 cupos aunque haya solo 9 reservas', async () => {
    mockBookingRepository.getByDate.mockResolvedValue(fullWithDuo)

    expect(await bookingModel.getAvailableSlots('trainer1', day)).toEqual(['10:00'])
  })

  it('no se reserva cuando las reservas guardadas ya ocupan los 10 cupos', async () => {
    // Primera lectura (horarios libres) vacía; la del aforo ve el horario lleno por el dúo
    mockBookingRepository.getByDate.mockResolvedValueOnce([]).mockResolvedValue(fullWithDuo)

    await expect(bookingModel.createBooking(newBooking, now)).rejects.toThrow(BookingCapacityError)
    expect(mockBookingRepository.createWithProgram).not.toHaveBeenCalled()
  })

  it('con un solo cupo libre, una reserva dúo no entra', async () => {
    mockBookingRepository.getByDate.mockResolvedValue(oneSeatLeft)
    mockProgramRepository.getByClient.mockResolvedValue([duoPlan])

    const error = await bookingModel.createBooking(newBooking, now).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(BookingCapacityError)
    expect((error as BookingCapacityError).current).toBe(9)
    expect(mockBookingRepository.createWithProgram).not.toHaveBeenCalled()
  })

  it('con un solo cupo libre, una reserva personal sí entra', async () => {
    mockBookingRepository.getByDate.mockResolvedValue(oneSeatLeft)
    mockProgramRepository.getByClient.mockResolvedValue([personalPlan])

    await bookingModel.createBooking(newBooking, now)

    expect(mockBookingRepository.createWithProgram).toHaveBeenCalledWith(newBooking, { requirePlan: false })
  })

  it('con un solo cupo libre en el gabinete el plan dúo no cuenta (no cubre esa zona)', async () => {
    const gabinete = { ...newBooking, zone: 'gabinete' as ZoneType }
    mockBookingRepository.getByDate.mockResolvedValue([])
    mockProgramRepository.getByClient.mockResolvedValue([duoPlan])

    await bookingModel.createBooking(gabinete, now)

    expect(mockBookingRepository.createWithProgram).toHaveBeenCalledWith(gabinete, { requirePlan: false })
  })

  it('si el plan del cliente no se puede usar, el aforo cuenta 1 y la base da el motivo', async () => {
    mockBookingRepository.getByDate.mockResolvedValue(oneSeatLeft)
    mockProgramRepository.getByClient.mockResolvedValue([{ ...duoPlan, usedSessions: 12 }])

    await bookingModel.createBooking(newBooking, now)

    expect(mockBookingRepository.createWithProgram).toHaveBeenCalled()
  })

  it('con cupo de sobra no consulta el plan del cliente', async () => {
    mockBookingRepository.getByDate.mockResolvedValue([taken('a')])

    await bookingModel.createBooking(newBooking, now)

    expect(mockProgramRepository.getByClient).not.toHaveBeenCalled()
  })

  describe('reprogramar una cita dúo', () => {
    const original: Booking = { ...newBooking, id: 'mine', date: new Date(2026, 10, 11), time: '10:00', isDuo: true, programId: 'duo-plan' }
    const target: RescheduleTarget = {
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: day,
      time: '09:00',
      zone: 'gym',
      startsAt: new Date(2026, 10, 12, 9, 0),
      clientTimezone: 'America/Lima',
    }

    beforeEach(() => {
      mockBookingRepository.getById.mockResolvedValue(original)
      mockBookingRepository.getByClient.mockResolvedValue([original])
      mockBookingRepository.rescheduleWithProgram.mockImplementation(async (_id: string, _c: string, t: RescheduleTarget) => ({ ...original, ...t }))
    })

    it('necesita 2 cupos libres en el destino', async () => {
      mockBookingRepository.getByDate.mockResolvedValue(oneSeatLeft)

      await expect(bookingModel.rescheduleBooking('mine', 'client1', target, now)).rejects.toThrow(BookingCapacityError)
      expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
    })

    it('no se mueve al gabinete: el dúo es solo para el gym', async () => {
      mockBookingRepository.getByDate.mockResolvedValue([])

      const error = await bookingModel
        .rescheduleBooking('mine', 'client1', { ...target, zone: 'gabinete' }, now)
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(BookingPlanRequiredError)
      expect((error as BookingPlanRequiredError).reason).toBe('gym_only')
      expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
    })

    it('con 2 cupos libres se mueve y sigue siendo dúo', async () => {
      mockBookingRepository.getByDate.mockResolvedValue(oneSeatLeft.slice(1))

      const moved = await bookingModel.rescheduleBooking('mine', 'client1', target, now)

      expect(moved.isDuo).toBe(true)
      expect(mockProgramRepository.getByClient).not.toHaveBeenCalled()
    })
  })
})

describe('BookingModel: horario de atención del gimnasio (horario hito 1)', () => {
  let bookingModel: BookingModel
  const now = new Date(2026, 10, 10, 6, 0)
  // 2026-11-16 es lunes; 2026-11-22 domingo
  const monday = new Date(2026, 10, 16)
  const sunday = new Date(2026, 10, 22)
  const john: Trainer = {
    id: 'trainer1',
    userId: 'u1',
    name: 'John',
    availableSlots: ['05:00', '09:00', '10:00', '20:00', '21:00'],
  }

  // Lunes a viernes 06:00–20:00, sábado 06:00–13:00, domingo cerrado
  const GYM_HOURS: WeeklyBusinessHours = [
    { weekday: 0, isOpen: false, opensAt: null, lastStartAt: null },
    ...[1, 2, 3, 4, 5].map(weekday => ({ weekday, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' })),
    { weekday: 6, isOpen: true, opensAt: '06:00', lastStartAt: '13:00' },
  ]

  const newBooking = (overrides: Partial<Booking>): Omit<Booking, 'id'> => ({
    clientId: 'client1',
    trainerId: 'trainer1',
    trainerName: 'Entrenador John',
    date: monday,
    time: '09:00',
    duration: 60,
    zone: 'gym',
    status: 'confirmed',
    ...overrides,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    bookingModel = new BookingModel(mockDataService)
    mockBusinessHoursRepository.getSchedule.mockResolvedValue(scheduleFrom(GYM_HOURS))
    mockTrainerRepository.getById.mockResolvedValue(john)
    mockTrainerRepository.getSchedule.mockResolvedValue(null)
    mockBookingRepository.getByDate.mockResolvedValue([])
    mockBookingRepository.getByClient.mockResolvedValue([])
    mockProgramRepository.getByClient.mockResolvedValue([])
    mockBookingRepository.createWithProgram.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'new' }))
  })

  it('reserva dentro del horario, también a la hora del último inicio', async () => {
    await expect(bookingModel.createBooking(newBooking({ time: '20:00' }), now)).resolves.toMatchObject({ id: 'new' })
  })

  it('rechaza un día cerrado sin guardar nada', async () => {
    const error = await bookingModel.createBooking(newBooking({ date: sunday }), now).catch(e => e)

    expect(error).toBeInstanceOf(BookingOutsideBusinessHoursError)
    expect(error.reason).toBe('closed_day')
    expect(error.message).toBe('El gimnasio no atiende ese día')
    expect(mockBookingRepository.createWithProgram).not.toHaveBeenCalled()
  })

  it('rechaza una hora antes de abrir o después del último inicio aunque el entrenador la tenga libre', async () => {
    for (const time of ['05:00', '21:00']) {
      const error = await bookingModel.createBooking(newBooking({ time }), now).catch(e => e)
      expect(error).toBeInstanceOf(BookingOutsideBusinessHoursError)
      expect(error.reason).toBe('outside_hours')
      expect(error.message).toBe('Esa hora está fuera del horario de atención del gimnasio')
    }
    expect(mockBookingRepository.createWithProgram).not.toHaveBeenCalled()
  })

  it('no asume un horario si no se puede leer: el error llega a la vista', async () => {
    mockBusinessHoursRepository.getSchedule.mockRejectedValue(new Error('No se pudo leer el horario de atención'))

    await expect(bookingModel.createBooking(newBooking({}), now)).rejects.toThrow('No se pudo leer el horario de atención')
    expect(mockBookingRepository.createWithProgram).not.toHaveBeenCalled()
  })

  describe('al mover una cita', () => {
    const original: Booking = { ...newBooking({}), id: 'b1', programId: 'program1' }
    const target = (overrides: Partial<RescheduleTarget>): RescheduleTarget => ({
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: monday,
      time: '10:00',
      zone: 'gym',
      startsAt: new Date(2026, 10, 16, 10, 0),
      clientTimezone: 'America/Lima',
      ...overrides,
    })

    beforeEach(() => {
      mockBookingRepository.getById.mockResolvedValue(original)
      mockBookingRepository.getByClient.mockResolvedValue([original])
      mockBookingRepository.rescheduleWithProgram.mockImplementation(
        async (_id: string, _client: string, t: RescheduleTarget) => ({ ...original, ...t })
      )
    })

    it('mueve dentro del horario', async () => {
      await expect(bookingModel.rescheduleBooking('b1', 'client1', target({}), now)).resolves.toMatchObject({ time: '10:00' })
    })

    it('rechaza mover a un día cerrado o fuera de horario sin cambiar la cita', async () => {
      await expect(
        bookingModel.rescheduleBooking('b1', 'client1', target({ date: sunday, startsAt: new Date(2026, 10, 22, 10, 0) }), now)
      ).rejects.toBeInstanceOf(BookingOutsideBusinessHoursError)
      await expect(
        bookingModel.rescheduleBooking('b1', 'client1', target({ time: '21:00', startsAt: new Date(2026, 10, 16, 21, 0) }), now)
      ).rejects.toBeInstanceOf(BookingOutsideBusinessHoursError)
      expect(mockBookingRepository.rescheduleWithProgram).not.toHaveBeenCalled()
    })
  })
})

describe('BookingModel: horas que se ofrecen según el horario de atención (horario hito 2)', () => {
  let bookingModel: BookingModel
  // 2026-11-16 es lunes; 2026-11-22 domingo
  const monday = new Date(2026, 10, 16)
  const sunday = new Date(2026, 10, 22)
  const john: Trainer = {
    id: 'trainer1',
    userId: 'u1',
    name: 'John',
    availableSlots: ['05:30', '06:00', '10:00', '20:00', '20:30'],
  }

  // Lunes a viernes 06:00–20:00, sábado 06:00–13:00, domingo cerrado
  const GYM_HOURS: WeeklyBusinessHours = [
    { weekday: 0, isOpen: false, opensAt: null, lastStartAt: null },
    ...[1, 2, 3, 4, 5].map(weekday => ({ weekday, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' })),
    { weekday: 6, isOpen: true, opensAt: '06:00', lastStartAt: '13:00' },
  ]
  const WITH_SUNDAY: WeeklyBusinessHours = GYM_HOURS.map(day =>
    day.weekday === 0 ? { weekday: 0, isOpen: true, opensAt: '08:00', lastStartAt: '12:00' } : day
  )

  // Semana del entrenador: 0 = lunes … 6 = domingo
  const day = (name: string, times: string[]) => ({ day: name, slots: times.map(time => ({ time, available: true })) })
  const weekly = {
    trainerId: 'trainer1',
    trainerName: 'John',
    weeklySchedule: [
      day('Lunes', ['05:30', '07:00', '20:00', '21:00']),
      day('Martes', []),
      day('Miércoles', []),
      day('Jueves', []),
      day('Viernes', []),
      day('Sábado', []),
      day('Domingo', ['08:00', '09:00', '13:00']),
    ],
  }

  beforeEach(() => {
    vi.clearAllMocks()
    bookingModel = new BookingModel(mockDataService)
    mockBusinessHoursRepository.getSchedule.mockResolvedValue(scheduleFrom(GYM_HOURS))
    mockTrainerRepository.getById.mockResolvedValue(john)
    mockTrainerRepository.getSchedule.mockResolvedValue(weekly)
    mockBookingRepository.getByDate.mockResolvedValue([])
  })

  it('no ofrece las horas que el entrenador marcó fuera del horario de atención', async () => {
    expect(await bookingModel.getAvailableSlots('trainer1', monday)).toEqual(['07:00', '20:00'])
  })

  it('no ofrece horas en un día cerrado aunque el entrenador las tenga marcadas', async () => {
    expect(await bookingModel.getAvailableSlots('trainer1', sunday)).toEqual([])
  })

  it('ofrece el domingo cuando el gimnasio abre ese día, solo dentro de su horario', async () => {
    mockBusinessHoursRepository.getSchedule.mockResolvedValue(scheduleFrom(WITH_SUNDAY))

    expect(await bookingModel.getAvailableSlots('trainer1', sunday)).toEqual(['08:00', '09:00'])
  })

  it('sin horario del entrenador, filtra también sus horas por defecto', async () => {
    mockTrainerRepository.getSchedule.mockResolvedValue(null)

    expect(await bookingModel.getAvailableSlots('trainer1', monday)).toEqual(['06:00', '10:00', '20:00'])
  })

  it('si el horario no se puede leer, el error llega a la vista en lugar de ofrecer horas', async () => {
    mockBusinessHoursRepository.getSchedule.mockRejectedValue(new Error('No se pudo leer el horario de atención'))

    await expect(bookingModel.getAvailableSlots('trainer1', monday)).rejects.toThrow('No se pudo leer el horario de atención')
  })

  it('entrega el horario de atención para el calendario', async () => {
    expect(await bookingModel.getBusinessHours()).toEqual(scheduleFrom(GYM_HOURS))
  })

  it('usa el horario vigente en la fecha de la cita (horario hito 3)', async () => {
    // Desde el 2026-11-22 abre el domingo; el domingo 2026-11-15 sigue cerrado
    mockBusinessHoursRepository.getSchedule.mockResolvedValue([
      { effectiveFrom: '2000-01-01', hours: GYM_HOURS },
      { effectiveFrom: '2026-11-22', hours: WITH_SUNDAY },
    ])

    expect(await bookingModel.getAvailableSlots('trainer1', new Date(2026, 10, 15))).toEqual([])
    expect(await bookingModel.getAvailableSlots('trainer1', sunday)).toEqual(['08:00', '09:00'])
  })
})
