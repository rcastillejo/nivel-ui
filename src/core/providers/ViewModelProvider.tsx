'use client';

import React, { createContext, useContext, useEffect, useMemo, ReactNode } from 'react';
import { observer } from 'mobx-react-lite';
import { BookingViewModel } from '../view-models/BookingViewModel';
import { BookingModel } from '../models/BookingModel';
import { ProgramViewModel } from '../view-models/ProgramViewModel';
import { ProgramModel } from '../models/ProgramModel';
import { TrainerViewModel } from '../view-models/TrainerViewModel';
import { TrainerModel } from '../models/TrainerModel';
import { ClientViewModel } from '../view-models/ClientViewModel';
import { ClientModel } from '../models/ClientModel';
import { ClientAppointmentsViewModel } from '../view-models/ClientAppointmentsViewModel';
import { RescheduleViewModel } from '../view-models/RescheduleViewModel';
import { UsualBookingViewModel } from '../view-models/UsualBookingViewModel';
import { RegisterAttendanceViewModel } from '../view-models/RegisterAttendanceViewModel';
import { UsualBookingModel } from '../models/UsualBookingModel';
import { BusinessHoursViewModel } from '../view-models/BusinessHoursViewModel';
import { BusinessHoursModel } from '../models/BusinessHoursModel';
import { GymSettingsViewModel } from '../view-models/GymSettingsViewModel';
import { GymSettingsModel } from '../models/GymSettingsModel';
import { NotificationsViewModel } from '../view-models/NotificationsViewModel';
import { OnboardingViewModel } from '../view-models/OnboardingViewModel';
import { OnboardingModel } from '../models/OnboardingModel';
import { LocalOnboardingStateStore } from '../services/LocalOnboardingStateStore';
import { SupabasePushSubscriptionRepository } from '../services/SupabasePushSubscriptionRepository';
import { LocalPushSubscriptionRepository } from '../services/LocalPushSubscriptionRepository';
import { BrowserPushDevice } from '../services/BrowserPushDevice';
import { BookingCommandsModel } from '../models/BookingCommandsModel';
import { IBookingCommands, INoticeTrigger, IVapidKeySource } from '../repositories';
import { EdgeFunctionBookingCommands } from '../services/EdgeFunctionBookingCommands';
import { LocalBookingCommands } from '../services/LocalBookingCommands';
import { EdgeFunctionNoticeTrigger, NoopNoticeTrigger } from '../services/EdgeFunctionNoticeTrigger';
import { EdgeFunctionVapidKeySource, StaticVapidKeySource } from '../services/EdgeFunctionVapidKeySource';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { getVapidPublicKey } from '@/lib/env';
import { useDataService, useIsLocalStorageFallback } from './DataProvider';
import { useAuthViewModel } from './AuthProvider';

interface ViewModelContextType {
  bookingVM: BookingViewModel;
  programVM: ProgramViewModel;
  trainerVM: TrainerViewModel;
  clientVM: ClientViewModel;
  clientAppointmentsVM: ClientAppointmentsViewModel;
  rescheduleVM: RescheduleViewModel;
  usualBookingVM: UsualBookingViewModel;
  registerAttendanceVM: RegisterAttendanceViewModel;
  businessHoursVM: BusinessHoursViewModel;
  gymSettingsVM: GymSettingsViewModel;
  notificationsVM: NotificationsViewModel;
  onboardingVM: OnboardingViewModel;
}

const ViewModelContext = createContext<ViewModelContextType | null>(null);

interface ViewModelProviderProps {
  children: ReactNode;
}

export const ViewModelProvider = observer(function ViewModelProvider({ children }: ViewModelProviderProps) {
  const service = useDataService();
  const isLocalStorageFallback = useIsLocalStorageFallback();
  const authVM = useAuthViewModel();

  const viewModels = useMemo(() => {
    const bookingModel = new BookingModel(service);
    const programModel = new ProgramModel(service);
    const trainerModel = new TrainerModel(service);
    const clientModel = new ClientModel(service);

    // Con Supabase las reservas se ejecutan en la Edge Function (reglas garantizadas en
    // el servidor); sin Supabase (modo local) se ejecutan los mismos casos de uso en el navegador.
    const supabase = getSupabaseBrowserClient();
    const commands: IBookingCommands =
      supabase && !isLocalStorageFallback
        ? new EdgeFunctionBookingCommands(supabase)
        : new LocalBookingCommands(
            new BookingCommandsModel(bookingModel, programModel),
            () => authVM.currentUser?.id ?? ''
          );

    // Tras cancelar o congelar, el navegador del entrenador pide enviar los avisos al cliente.
    const notices: INoticeTrigger =
      supabase && !isLocalStorageFallback ? new EdgeFunctionNoticeTrigger(supabase) : new NoopNoticeTrigger();

    const bookingVM = new BookingViewModel(bookingModel, commands);
    const programVM = new ProgramViewModel(programModel, notices);
    const trainerVM = new TrainerViewModel(bookingModel, trainerModel, notices);
    const clientVM = new ClientViewModel(clientModel);
    const clientAppointmentsVM = new ClientAppointmentsViewModel(bookingModel, commands);
    const rescheduleVM = new RescheduleViewModel(bookingModel, commands);
    const usualBookingVM = new UsualBookingViewModel(new UsualBookingModel(bookingModel), commands);
    const registerAttendanceVM = new RegisterAttendanceViewModel(bookingModel, clientModel, commands);
    const businessHoursVM = new BusinessHoursViewModel(new BusinessHoursModel(service));
    const gymSettingsVM = new GymSettingsViewModel(new GymSettingsModel(service));

    const pushSubscriptions =
      supabase && !isLocalStorageFallback
        ? new SupabasePushSubscriptionRepository(supabase)
        : new LocalPushSubscriptionRepository();
    // Con Supabase la clave pública se pide a la función notices: cambiarla no obliga a redesplegar
    const vapidKeys: IVapidKeySource =
      supabase && !isLocalStorageFallback
        ? new EdgeFunctionVapidKeySource(supabase)
        : new StaticVapidKeySource(getVapidPublicKey());
    const notificationsVM = new NotificationsViewModel(pushSubscriptions, new BrowserPushDevice(), vapidKeys);

    const onboardingVM = new OnboardingViewModel(new OnboardingModel(), new LocalOnboardingStateStore());

    return { bookingVM, programVM, trainerVM, clientVM, clientAppointmentsVM, rescheduleVM, usualBookingVM, registerAttendanceVM, businessHoursVM, gymSettingsVM, notificationsVM, onboardingVM };
  }, [service, isLocalStorageFallback, authVM]);

  useEffect(() => {
    viewModels.clientVM.loadClients();
  }, [viewModels]);

  // Al cerrar sesión, este celular deja de recibir los avisos de esa cuenta
  useEffect(() => {
    authVM.setBeforeSignOut(() => viewModels.notificationsVM.forgetDevice());
    return () => authVM.setBeforeSignOut(null);
  }, [authVM, viewModels]);

  useEffect(() => {
    viewModels.bookingVM.setClientId(authVM.currentUser?.id ?? '');
  }, [authVM.currentUser, viewModels.bookingVM]);

  return (
    <ViewModelContext.Provider value={viewModels}>
      {children}
    </ViewModelContext.Provider>
  );
});

export function useViewModels(): ViewModelContextType {
  const context = useContext(ViewModelContext);
  if (!context) {
    throw new Error('useViewModels debe usarse dentro de ViewModelProvider');
  }
  return context;
}

export function useBookingViewModel() {
  const { bookingVM } = useViewModels();
  return bookingVM;
}

export function useProgramViewModel() {
  const { programVM } = useViewModels();
  return programVM;
}

export function useTrainerViewModel() {
  const { trainerVM } = useViewModels();
  return trainerVM;
}

export function useClientViewModel() {
  const { clientVM } = useViewModels();
  return clientVM;
}

export function useClientAppointmentsViewModel(): ClientAppointmentsViewModel {
  const { clientAppointmentsVM } = useViewModels();
  return clientAppointmentsVM;
}

export function useRescheduleViewModel(): RescheduleViewModel {
  const { rescheduleVM } = useViewModels();
  return rescheduleVM;
}

/** Reserva en un toque de la hora de siempre (PRD adopcion-app-vs-chat, hito 2). */
export function useUsualBookingViewModel(): UsualBookingViewModel {
  const { usualBookingVM } = useViewModels();
  return usualBookingVM;
}

export function useRegisterAttendanceViewModel(): RegisterAttendanceViewModel {
  const { registerAttendanceVM } = useViewModels();
  return registerAttendanceVM;
}

/** Horario del gimnasio que edita el administrador (PRD horario-atencion-gym, hito 3). */
export function useBusinessHoursViewModel(): BusinessHoursViewModel {
  const { businessHoursVM } = useViewModels();
  return businessHoursVM;
}

export function useGymSettingsViewModel(): GymSettingsViewModel {
  const { gymSettingsVM } = useViewModels();
  return gymSettingsVM;
}

export function useNotificationsViewModel(): NotificationsViewModel {
  const { notificationsVM } = useViewModels();
  return notificationsVM;
}

export function useOnboardingViewModel(): OnboardingViewModel {
  const { onboardingVM } = useViewModels();
  return onboardingVM;
}
