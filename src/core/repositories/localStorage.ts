import { addDays, format, parseISO } from 'date-fns';
import { Trainer, Booking, TrainerSchedule, Client, Program, RescheduleTarget, FreezeExtension, FreezePeriod, BusinessHoursChange, BusinessHoursSchedule } from '../types';
import { IClientRepository, ITrainerRepository, IBookingRepository, IProgramRepository, IBusinessHoursRepository, IGymSettingsRepository, IDataService, PlanRequirement, FreezeResult } from './index';
import { DEFAULT_BUSINESS_HOURS, scheduleFrom } from '../utils/businessHours';
import { programEndDate } from '../utils/planDates';
import {
  checkPlanWindow,
  effectiveStatus,
  freezeAt,
  freezeEnd,
  freezeError,
  freezeExtensionDays,
  startedByManualDate,
  isExpiredBySessions,
  pickPlanForBooking,
  sessionDay,
  planToday,
} from '../utils/planEligibility';
import { BookingPlanRequiredError, BusinessHoursSaveError, GymSettingsSaveError, ProgramFreezeError } from '../types/errors';

// Horarios preestablecidos por día (Lunes a Sábado)
const getDefaultScheduleForDay = (dayIndex: number) => {
  if (dayIndex === 5) { // Sábado (índice 5)
    return ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00']; // Hasta 1pm
  }
  return ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00']; // Lunes a Viernes hasta 8pm
};

const daysOfWeek = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

// Datos iniciales para demo coherente
const initialData = {
  clients: [
    { id: 'client1', name: 'María González',  email: 'maria.gonzalez@email.com',   phone: '+34 611 000 001', status: 'active' as const, createdAt: new Date(2025, 0, 1) },
    { id: 'client2', name: 'Carlos Ruiz',     email: 'carlos.ruiz@email.com',      phone: '+34 611 000 002', status: 'active' as const, createdAt: new Date(2025, 0, 2) },
    { id: 'client3', name: 'Ana Martín',      email: 'ana.martin@email.com',       phone: '+34 611 000 003', status: 'active' as const, createdAt: new Date(2025, 0, 3) },
    { id: 'client4', name: 'Luis Torres',     email: 'luis.torres@email.com',      phone: '+34 611 000 004', status: 'active' as const, createdAt: new Date(2025, 0, 4) },
    { id: 'client5', name: 'Patricia Vega',   email: 'patricia.vega@email.com',    phone: '+34 611 000 005', status: 'active' as const, createdAt: new Date(2025, 0, 5) },
    { id: 'client6', name: 'Roberto Silva',   email: 'roberto.silva@email.com',    phone: '+34 611 000 006', status: 'active' as const, createdAt: new Date(2025, 0, 6) },
    { id: 'client7', name: 'Laura Mendoza',   email: 'laura.mendoza@email.com',    phone: '+34 611 000 007', status: 'active' as const, createdAt: new Date(2025, 0, 7) },
    { id: 'client8', name: 'Diego Castro',    email: 'diego.castro@email.com',     phone: '+34 611 000 008', status: 'active' as const, createdAt: new Date(2025, 0, 8) },
    { id: 'client9', name: 'Luis Castillejo', email: 'luis.castillejo@email.com',  phone: '+34 611 000 009', status: 'active' as const, createdAt: new Date(2025, 0, 9) },
  ] as Client[],
  trainers: [
    {
      id: 'trainer1',
      userId: 'trainer1',
      name: 'Diego Lamas',
      // Horarios dinámicos basados en el calendario del entrenador
      availableSlots: ['09:00', '10:00', '11:00', '16:00', '17:00', '18:00']
    },
    {
      id: 'trainer2',
      userId: 'trainer2',
      name: 'Jeanpierre Casas',
      // Horarios dinámicos basados en el calendario del entrenador
      availableSlots: ['08:00', '09:00', '15:00', '16:00', '19:00', '20:00']
    }
  ],
  bookings: [
    {
      id: 'booking1',
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador Diego Lamas',
      date: new Date(2026, 0, 22), // 22 enero 2026
      time: '09:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'confirmed' as const
    },
    {
      id: 'booking2',
      clientId: 'client2',
      trainerId: 'trainer2',
      trainerName: 'Entrenador Jeanpierre Casas',
      date: new Date(2026, 0, 23), // 23 enero 2026
      time: '16:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'confirmed' as const
    },
    {
      id: 'booking3',
      clientId: 'client3',
      trainerId: 'trainer1',
      trainerName: 'Entrenador Diego Lamas',
      date: new Date(2026, 0, 24), // 24 enero 2026
      time: '10:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'cancelled' as const
    },
    {
      id: 'booking4',
      clientId: 'client4',
      trainerId: 'trainer1',
      trainerName: 'Entrenador Diego Lamas',
      date: new Date(2026, 0, 22), // 22 enero 2026 - mismo día y hora que booking1
      time: '09:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'confirmed' as const
    },
    {
      id: 'booking5',
      clientId: 'client5',
      trainerId: 'trainer1',
      trainerName: 'Entrenador Diego Lamas',
      date: new Date(2026, 0, 22), // 22 enero 2026 - mismo día y hora que booking1
      time: '09:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'confirmed' as const
    },
    {
      id: 'booking6',
      clientId: 'client6',
      trainerId: 'trainer1',
      trainerName: 'Entrenador Diego Lamas',
      date: new Date(2026, 0, 22), // 22 enero 2026 - mismo día y hora que booking1
      time: '09:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'confirmed' as const
    },
    {
      id: 'booking7',
      clientId: 'client7',
      trainerId: 'trainer2',
      trainerName: 'Entrenador Jeanpierre Casas',
      date: new Date(2026, 0, 23), // 23 enero 2026 - mismo día y hora que booking2
      time: '16:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'confirmed' as const
    },
    {
      id: 'booking8',
      clientId: 'client8',
      trainerId: 'trainer2',
      trainerName: 'Entrenador Jeanpierre Casas',
      date: new Date(2026, 0, 23), // 23 enero 2026 - mismo día y hora que booking2
      time: '16:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'confirmed' as const
    },
    {
      id: 'booking9',
      clientId: 'client9',
      trainerId: 'trainer2',
      trainerName: 'Entrenador Jeanpierre Casas',
      date: new Date(2026, 1, 23), // 23 febrero 2026 - mismo día y hora que booking2
      time: '16:00',
      duration: 60,
      zone: 'gym' as const,
      status: 'confirmed' as const
    }
  ],
  trainerSchedules: [
    // Horario predefinido para Diego Lamas
    {
      trainerId: 'trainer1',
      trainerName: 'Diego Lamas',
      weeklySchedule: daysOfWeek.map((day, dayIndex) => ({
        day,
        slots: getDefaultScheduleForDay(dayIndex).map(time => ({
          time,
          available: ['09:00', '10:00', '11:00', '16:00', '17:00', '18:00'].includes(time)
        }))
      }))
    },
    // Horario predefinido para Jeanpierre Casas
    {
      trainerId: 'trainer2',
      trainerName: 'Jeanpierre Casas',
      weeklySchedule: daysOfWeek.map((day, dayIndex) => ({
        day,
        slots: getDefaultScheduleForDay(dayIndex).map(time => ({
          time,
          available: ['08:00', '09:00', '15:00', '16:00', '19:00', '20:00'].includes(time)
        }))
      }))
    }
  ]
};

class LocalStorageClientRepository implements IClientRepository {
  private readonly key = 'nivel-clients';

  async getAll(): Promise<Client[]> {
    const data = localStorage.getItem(this.key);
    if (!data) {
      await this.initializeData();
      return this.parseClients(JSON.stringify(initialData.clients));
    }
    return this.parseClients(data);
  }

  async getById(id: string): Promise<Client | null> {
    const clients = await this.getAll();
    return clients.find(c => c.id === id) || null;
  }

  async getByEmail(email: string): Promise<Client | null> {
    const clients = await this.getAll();
    return clients.find(c => c.email === email) || null;
  }

  async save(client: Client): Promise<void> {
    const clients = await this.getAll();
    const index = clients.findIndex(c => c.id === client.id);

    if (index >= 0) {
      clients[index] = client;
    } else {
      clients.push(client);
    }

    localStorage.setItem(this.key, JSON.stringify(clients));
  }

  async delete(id: string): Promise<void> {
    const clients = await this.getAll();
    const filtered = clients.filter(c => c.id !== id);
    localStorage.setItem(this.key, JSON.stringify(filtered));
  }

  private parseClients(data: string): Client[] {
    const parsed = JSON.parse(data);
    return parsed.map((c: Client) => ({
      ...c,
      createdAt: new Date(c.createdAt)
    }));
  }

  private async initializeData(): Promise<void> {
    localStorage.setItem(this.key, JSON.stringify(initialData.clients));
  }
}

class LocalStorageTrainerRepository implements ITrainerRepository {
  private readonly key = 'nivel-trainers';

  async getAll(): Promise<Trainer[]> {
    const data = localStorage.getItem(this.key);
    return data ? JSON.parse(data) : initialData.trainers;
  }

  async getById(id: string): Promise<Trainer | null> {
    const trainers = await this.getAll();
    return trainers.find(t => t.id === id) || null;
  }

  async getByAuthUserId(userId: string): Promise<Trainer | null> {
    const trainers = await this.getAll();
    return trainers.find(t => t.userId === userId) || null;
  }

  async save(trainer: Trainer): Promise<void> {
    const trainers = await this.getAll();
    const index = trainers.findIndex(t => t.id === trainer.id);
    
    if (index >= 0) {
      trainers[index] = trainer;
    } else {
      trainers.push(trainer);
    }
    
    localStorage.setItem(this.key, JSON.stringify(trainers));
  }

  async saveSchedule(schedule: TrainerSchedule): Promise<void> {
    const schedules = await this.getAllSchedules();
    const index = schedules.findIndex(s => s.trainerId === schedule.trainerId);
    
    if (index >= 0) {
      schedules[index] = schedule;
    } else {
      schedules.push(schedule);
    }
    
    localStorage.setItem('nivel-schedules', JSON.stringify(schedules));
  }

  async getSchedule(trainerId: string): Promise<TrainerSchedule | null> {
    const schedules = await this.getAllSchedules();
    return schedules.find(s => s.trainerId === trainerId) || null;
  }

  private async getAllSchedules(): Promise<TrainerSchedule[]> {
    const data = localStorage.getItem('nivel-schedules');
    return data ? JSON.parse(data) : [];
  }
}

class LocalStorageBookingRepository implements IBookingRepository {
  private readonly key = 'nivel-bookings';

  async getAll(): Promise<Booking[]> {
    const data = localStorage.getItem(this.key);
    if (!data) {
      // Inicializar con datos de demo la primera vez
      await this.initializeData();
      return this.parseBookings(JSON.stringify(initialData.bookings));
    }
    return this.parseBookings(data);
  }

  async getById(id: string): Promise<Booking | null> {
    const bookings = await this.getAll();
    return bookings.find(b => b.id === id) || null;
  }

  async getByDate(date: Date): Promise<Booking[]> {
    const bookings = await this.getAll();
    return bookings.filter(b => 
      b.date.toDateString() === date.toDateString()
    );
  }

  async getByTrainer(trainerId: string): Promise<Booking[]> {
    const bookings = await this.getAll();
    return bookings.filter(b => b.trainerId === trainerId);
  }

  async getByClient(clientId: string): Promise<Booking[]> {
    const bookings = await this.getAll();
    return bookings.filter(b => b.clientId === clientId);
  }

  async create(booking: Omit<Booking, 'id'>): Promise<Booking> {
    const newBooking: Booking = { ...booking, id: crypto.randomUUID() };
    await this.save(newBooking);
    return newBooking;
  }

  // Misma regla que la función SQL book_with_program. Tras leer, todo es síncrono (sin `await`
  // intermedio), así que en el navegador es atómico respecto a otras llamadas. Si no hay plan
  // usable y se exige, falla antes de guardar nada.
  async createWithProgram(booking: Omit<Booking, 'id'>, options: PlanRequirement = {}): Promise<Booking> {
    const bookings = await this.getAll();
    const programs = readStoredPrograms();
    const today = planToday();

    let programId: string | null = null;
    if ((booking.status ?? 'confirmed') === 'confirmed') {
      programId = pickPlanForBooking(
        programs, bookings, booking.clientId, sessionDay(booking), today, options.requirePlan ?? false, booking.zone
      );
    }

    // La reserva es dúo si la cubre un plan dúo (ocupa 2 cupos)
    const isDuo = programId !== null && programs.some(p => p.id === programId && p.isDuo === true);
    const newBooking: Booking = { ...booking, id: crypto.randomUUID(), programId, ...(isDuo && { isDuo: true }) };
    bookings.push(newBooking);
    localStorage.setItem(this.key, JSON.stringify(bookings));

    // Los planes del cliente que pasaron su fin o agotaron sesiones quedan vencidos
    programs.forEach((p, index) => {
      if (p.clientIds.includes(booking.clientId) && (p.status === 'active' || p.status === 'frozen') && p.id !== programId) {
        refreshPlan(programs, bookings, index, today);
      }
    });
    if (programId) {
      const index = programs.findIndex(p => p.id === programId);
      programs[index] = { ...programs[index], usedSessions: programs[index].usedSessions + 1 };
      refreshPlan(programs, bookings, index, today);
    }
    writeStoredPrograms(programs);
    return newBooking;
  }

  async save(booking: Booking): Promise<void> {
    const bookings = await this.getAll();
    const index = bookings.findIndex(b => b.id === booking.id);

    if (index >= 0) {
      bookings[index] = booking;
    } else {
      bookings.push(booking);
    }

    localStorage.setItem(this.key, JSON.stringify(bookings));
  }

  async update(id: string, booking: Partial<Booking>): Promise<void> {
    const bookings = await this.getAll();
    const index = bookings.findIndex(b => b.id === id);
    
    if (index >= 0) {
      bookings[index] = { ...bookings[index], ...booking };
      localStorage.setItem(this.key, JSON.stringify(bookings));
    }
  }

  async cancelIfConfirmed(id: string): Promise<boolean> {
    const bookings = await this.getAll();
    const index = bookings.findIndex(b => b.id === id);
    if (index < 0 || bookings[index].status !== 'confirmed') {
      return false;
    }
    bookings[index] = { ...bookings[index], status: 'cancelled' };
    localStorage.setItem(this.key, JSON.stringify(bookings));
    return true;
  }

  // Misma regla que la función SQL cancel_booking_with_program
  async cancelWithProgram(id: string, clientId: string): Promise<Booking | null> {
    const bookings = await this.getAll();
    const index = bookings.findIndex(b => b.id === id);
    if (index < 0 || bookings[index].clientId !== clientId || bookings[index].status !== 'confirmed') {
      return null;
    }
    const cancelled: Booking = { ...bookings[index], status: 'cancelled' };
    bookings[index] = cancelled;
    localStorage.setItem(this.key, JSON.stringify(bookings));

    if (cancelled.programId) {
      const programs = readStoredPrograms();
      const programIndex = programs.findIndex(p => p.id === cancelled.programId);
      if (programIndex >= 0) {
        const program = programs[programIndex];
        const today = planToday();
        // Vencido por agotar sesiones y aún dentro de fechas: recupera la sesión y vuelve a vigente.
        // Un plan que el entrenador terminó antes de tiempo no vuelve.
        const revive = !program.endedEarlyOn && isExpiredBySessions(program, today) && !programs.some(
          p => p.id !== program.id && p.status === 'active' && p.clientIds.includes(clientId)
        );
        programs[programIndex] = {
          ...program,
          usedSessions: program.usedSessions > 0 ? program.usedSessions - 1 : 0,
          status: revive ? 'active' : program.status,
        };
        refreshPlan(programs, bookings, programIndex, today);
        writeStoredPrograms(programs);
      }
    }
    return cancelled;
  }

  // Misma regla que la función SQL reschedule_booking_with_program
  async rescheduleWithProgram(
    id: string,
    clientId: string,
    target: RescheduleTarget,
    options: PlanRequirement = {}
  ): Promise<Booking | null> {
    const bookings = await this.getAll();
    const index = bookings.findIndex(b => b.id === id);
    if (index < 0 || bookings[index].clientId !== clientId || bookings[index].status !== 'confirmed') {
      return null;
    }
    const booking = bookings[index];
    const programs = readStoredPrograms();
    const today = planToday();
    const programIndex = programs.findIndex(p => p.id === booking.programId);

    // Con o sin bloqueo, una cita dúo (o de un plan dúo) solo se mueve dentro del gym
    if ((booking.isDuo || programs[programIndex]?.isDuo) && target.zone !== 'gym') {
      throw new BookingPlanRequiredError('gym_only');
    }

    // Con o sin bloqueo, no se mueve una cita a un día congelado de su plan
    const freeze = programIndex >= 0 ? freezeAt(programs[programIndex], sessionDay(target)) : undefined;
    if (freeze) {
      throw new BookingPlanRequiredError('frozen', freeze);
    }

    if (options.requirePlan) {
      const plan = programIndex >= 0 ? programs[programIndex] : undefined;
      if (!plan || !['active', 'frozen', 'pending'].includes(plan.status)) {
        throw new BookingPlanRequiredError('no_plan');
      }
      const check = checkPlanWindow(plan, bookings, sessionDay(target), today, booking.id);
      if (!check.ok) {
        throw new BookingPlanRequiredError('out_of_range', check.window);
      }
    }

    // Solo cambia el destino: estado, cliente, programa y duración se conservan
    const moved: Booking = {
      ...booking,
      trainerId: target.trainerId,
      trainerName: target.trainerName,
      date: target.date,
      time: target.time,
      zone: target.zone,
      startsAt: target.startsAt,
      clientTimezone: target.clientTimezone,
    };
    bookings[index] = moved;
    localStorage.setItem(this.key, JSON.stringify(bookings));

    if (programIndex >= 0) {
      refreshPlan(programs, bookings, programIndex, today);
      writeStoredPrograms(programs);
    }
    return moved;
  }

  async delete(id: string): Promise<void> {
    const bookings = await this.getAll();
    const filtered = bookings.filter(b => b.id !== id);
    localStorage.setItem(this.key, JSON.stringify(filtered));
  }

  private parseBookings(data: string): Booking[] {
    return parseStoredBookings(data);
  }

  private async initializeData(): Promise<void> {
    localStorage.setItem(this.key, JSON.stringify(initialData.bookings));
  }
}

class LocalStorageProgramRepository implements IProgramRepository {
  private readonly key = 'nivel-programs';

  async getAll(): Promise<Program[]> {
    const data = localStorage.getItem(this.key);
    if (!data) return [];
    return this.parsePrograms(data);
  }

  async getById(id: string): Promise<Program | null> {
    const programs = await this.getAll();
    return programs.find(p => p.id === id) || null;
  }

  async getByTrainer(trainerId: string): Promise<Program[]> {
    const programs = await this.getAll();
    return programs.filter(p => p.trainerId === trainerId);
  }

  async getByClient(clientId: string): Promise<Program[]> {
    const programs = await this.getAll();
    return programs.filter(p => p.clientIds.includes(clientId));
  }

  async create(program: Omit<Program, 'id'>): Promise<Program> {
    const newProgram: Program = { ...program, id: crypto.randomUUID() };
    await this.save(newProgram);
    return newProgram;
  }

  async save(program: Program): Promise<void> {
    const programs = await this.getAll();
    const index = programs.findIndex(p => p.id === program.id);

    if (index >= 0) {
      programs[index] = program;
    } else {
      programs.push(program);
    }

    localStorage.setItem(this.key, JSON.stringify(programs));
  }

  async consumeSession(id: string): Promise<Program | null> {
    return this.adjustUsedSessions(id, 1, p => p.usedSessions < p.totalSessions);
  }

  async restoreSession(id: string): Promise<Program | null> {
    return this.adjustUsedSessions(id, -1, p => p.status === 'active' && p.usedSessions > 0);
  }

  async recomputeDates(id: string): Promise<Program | null> {
    const programs = readStoredPrograms();
    const index = programs.findIndex(p => p.id === id);
    if (index < 0) return null;
    const bookingsData = localStorage.getItem(BOOKINGS_KEY);
    const bookings = bookingsData ? parseStoredBookings(bookingsData) : [];
    recomputePlanDates(programs, bookings, index);
    writeStoredPrograms(programs);
    return programs[index];
  }

  // Misma regla que la función SQL freeze_program; lectura y escritura sin `await` intermedio
  async freeze(id: string, start: string, days: number, extension?: FreezeExtension): Promise<FreezeResult> {
    const programs = readStoredPrograms();
    const index = programs.findIndex(p => p.id === id);
    if (index < 0) throw new ProgramFreezeError('not_found');
    const plan = programs[index];
    const today = planToday();
    const reason = freezeError(plan, start, days, today, extension);
    if (reason) throw new ProgramFreezeError(reason);

    const end = freezeEnd(start, days);
    const extensionDays = freezeExtensionDays(plan, days);
    // freezeError ya exige la extensión con nota cuando hay días de más
    const period: FreezePeriod = extension && extensionDays > 0
      ? { start, end, extensionDays, note: extension.note.trim() }
      : { start, end };
    const bookingsData = localStorage.getItem(BOOKINGS_KEY);
    const bookings = bookingsData ? parseStoredBookings(bookingsData) : [];
    let cancelled = 0;
    const updatedBookings = bookings.map(b => {
      if (b.programId !== id || b.status !== 'confirmed') return b;
      const day = sessionDay(b);
      if (day < start || day > end) return b;
      cancelled++;
      return { ...b, status: 'cancelled' as const };
    });
    localStorage.setItem(BOOKINGS_KEY, JSON.stringify(updatedBookings));

    const frozen: Program = {
      ...plan,
      endDate: addDays(plan.endDate!, days),
      usedSessions: Math.max(0, plan.usedSessions - cancelled),
      freezes: [...(plan.freezes ?? []), period],
      // Un plan de inicio manual que ya empezó pasa a vigente (como refresh_program_status)
      status: start <= today ? 'frozen' : startedByManualDate(plan, today) ? 'active' : plan.status,
    };
    programs[index] = frozen;
    writeStoredPrograms(programs);
    return { program: frozen, cancelled };
  }

  // Lectura y escritura sin `await` intermedio: en el navegador es atómico respecto a otras llamadas
  private adjustUsedSessions(
    id: string,
    delta: number,
    canApply: (program: Program) => boolean
  ): Program | null {
    const data = localStorage.getItem(this.key);
    if (!data) return null;
    const programs = this.parsePrograms(data);
    const index = programs.findIndex(p => p.id === id);
    if (index < 0 || !canApply(programs[index])) return null;

    const updated: Program = { ...programs[index], usedSessions: programs[index].usedSessions + delta };
    programs[index] = updated;
    localStorage.setItem(this.key, JSON.stringify(programs));
    return updated;
  }

  async delete(id: string): Promise<void> {
    const programs = await this.getAll();
    const filtered = programs.filter(p => p.id !== id);
    localStorage.setItem(this.key, JSON.stringify(filtered));
  }

  private parsePrograms(data: string): Program[] {
    return parseStoredPrograms(data);
  }
}

// ---------------------------------------------------------------------------
// Planes y reservas en modo local: la misma regla que las funciones SQL de la
// migraciones 20261212100000, 20261213000000 y 20261215000000 (book_with_program, freeze_program,
// cancel_booking_with_program, reschedule_booking_with_program, recompute_program_dates y
// refresh_program_status). Las fechas de un plan se cuentan en hora de Lima.
// ---------------------------------------------------------------------------

const PROGRAMS_KEY = 'nivel-programs';
const BOOKINGS_KEY = 'nivel-bookings';

type StoredProgram = Omit<Program, 'startDate' | 'endDate' | 'purchasedAt' | 'endedEarlyOn'> & {
  startDate: string | null;
  endDate: string | null;
  purchasedAt?: string;
  endedEarlyOn?: string;
};

function parseStoredPrograms(data: string): Program[] {
  const parsed = JSON.parse(data) as StoredProgram[];
  return parsed.map(({ purchasedAt, endedEarlyOn, ...p }) => ({
    ...p,
    startDate: p.startDate ? new Date(p.startDate) : null,
    endDate: p.endDate ? new Date(p.endDate) : null,
    ...(purchasedAt !== undefined && { purchasedAt: new Date(purchasedAt) }),
    ...(endedEarlyOn !== undefined && { endedEarlyOn: new Date(endedEarlyOn) }),
  }));
}

function readStoredPrograms(): Program[] {
  const data = localStorage.getItem(PROGRAMS_KEY);
  return data ? parseStoredPrograms(data) : [];
}

function writeStoredPrograms(programs: Program[]): void {
  localStorage.setItem(PROGRAMS_KEY, JSON.stringify(programs));
}

function parseStoredBookings(data: string): Booking[] {
  const parsed = JSON.parse(data) as Array<Omit<Booking, 'date' | 'startsAt'> & { date: string; startsAt?: string }>;
  return parsed.map((b) => ({
    ...b,
    date: new Date(b.date),
    startsAt: b.startsAt ? new Date(b.startsAt) : undefined
  }));
}

/**
 * Recalcula en sitio las fechas del plan `programs[index]` si tiene fechas automáticas y aún
 * no empezó: inicio = primera sesión confirmada, fin según su duración; sin sesiones, pendiente.
 */
function recomputePlanDates(programs: Program[], bookings: Booking[], index: number): void {
  const plan = programs[index];
  const today = planToday();
  const started = plan.startDate !== null && format(plan.startDate, 'yyyy-MM-dd') <= today;
  if (!plan.autoDates || (plan.status !== 'pending' && plan.status !== 'active') || started) {
    return;
  }

  const days = bookings
    .filter(b => b.programId === plan.id && b.status === 'confirmed')
    .map(sessionDay)
    .sort();

  if (days.length === 0) {
    programs[index] = { ...plan, status: 'pending', startDate: null, endDate: null };
    return;
  }

  const first = days[0];
  const end = programEndDate(first, plan.planType ?? 'custom', plan.durationMonths, plan.durationDays);
  programs[index] = { ...plan, status: 'active', startDate: parseISO(first), endDate: parseISO(end) };
}

/** Recalcula fechas y marca como vencido el plan `programs[index]` si corresponde (refresh_program_status). */
function refreshPlan(programs: Program[], bookings: Booking[], index: number, today: string): void {
  recomputePlanDates(programs, bookings, index);
  programs[index] = { ...programs[index], status: effectiveStatus(programs[index], bookings, today) };
}

/** En el modo de demostración el horario no se edita: es el horario actual del gimnasio. */
class LocalStorageBusinessHoursRepository implements IBusinessHoursRepository {
  async getSchedule(): Promise<BusinessHoursSchedule> {
    return scheduleFrom(DEFAULT_BUSINESS_HOURS.map(day => ({ ...day })));
  }

  async isAdmin(): Promise<boolean> {
    return false;
  }

  async countBookingsOutside(): Promise<number> {
    throw new BusinessHoursSaveError('not_admin');
  }

  async save(): Promise<void> {
    throw new BusinessHoursSaveError('not_admin');
  }

  async listChanges(): Promise<BusinessHoursChange[]> {
    return [];
  }
}

/** En el modo de demostración no se exige plan, la guía queda apagada y nadie administra los ajustes. */
class LocalStorageGymSettingsRepository implements IGymSettingsRepository {
  async getRequirePlan(): Promise<boolean> {
    return false;
  }

  async setRequirePlan(): Promise<void> {
    throw new GymSettingsSaveError('not_admin');
  }

  async getOnboardingGuideEnabled(): Promise<boolean> {
    return false;
  }

  async setOnboardingGuideEnabled(): Promise<void> {
    throw new GymSettingsSaveError('not_admin');
  }
}

export class LocalStorageDataService implements IDataService {
  clients: IClientRepository;
  trainers: ITrainerRepository;
  bookings: IBookingRepository;
  programs: IProgramRepository;
  businessHours: IBusinessHoursRepository;
  settings: IGymSettingsRepository;

  constructor() {
    this.clients = new LocalStorageClientRepository();
    this.trainers = new LocalStorageTrainerRepository();
    this.bookings = new LocalStorageBookingRepository();
    this.programs = new LocalStorageProgramRepository();
    this.businessHours = new LocalStorageBusinessHoursRepository();
    this.settings = new LocalStorageGymSettingsRepository();
  }

  async initialize(): Promise<void> {
    // Inicializar datos de demo si no existen
    const trainers = await this.trainers.getAll();
    if (trainers.length === 0) {
      for (const trainer of initialData.trainers) {
        await this.trainers.save(trainer);
      }
    }

    // Inicializar horarios preestablecidos si no existen
    const schedules = await this.getAllSchedules();
    if (schedules.length === 0) {
      for (const schedule of initialData.trainerSchedules) {
        await this.trainers.saveSchedule(schedule);
      }
    }
  }

  private async getAllSchedules(): Promise<TrainerSchedule[]> {
    const data = localStorage.getItem('nivel-schedules');
    return data ? JSON.parse(data) : [];
  }

  async clear(): Promise<void> {
    localStorage.removeItem('nivel-clients');
    localStorage.removeItem('nivel-trainers');
    localStorage.removeItem('nivel-bookings');
    localStorage.removeItem('nivel-schedules');
    localStorage.removeItem('nivel-programs');
  }
}