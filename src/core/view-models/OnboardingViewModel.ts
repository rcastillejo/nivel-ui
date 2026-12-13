import { makeAutoObservable } from 'mobx';
import { OnboardingModel } from '../models/OnboardingModel';
import { IOnboardingStateStore } from '../repositories';
import {
  ClientOnboardingFacts,
  OnboardingProfile,
  OnboardingState,
  OnboardingStep,
  OnboardingStepId,
  TrainerOnboardingFacts,
  TrainerSchedule,
} from '../types';

/**
 * Guía de primeros pasos (PRD guia-primeros-pasos). Se abre sola una vez mientras falten
 * pasos y no se haya cerrado en este dispositivo; después se abre desde su acceso.
 * Los pasos se calculan solo cuando ya llegaron los datos de la cuenta.
 */
export class OnboardingViewModel {
  isOpen = false;
  state: OnboardingState = { dismissed: false, seen: [] };
  facts: ClientOnboardingFacts | null = null;
  trainerFacts: TrainerOnboardingFacts | null = null;

  private key: string | null = null;
  private autoOpenChecked = false;

  constructor(
    private model: OnboardingModel,
    private store: IOnboardingStateStore
  ) {
    makeAutoObservable(this);
  }

  start(userId: string, profile: OnboardingProfile): void {
    const key = `${profile}:${userId}`;
    if (key === this.key) return;
    this.key = key;
    this.state = this.store.load(key);
    this.facts = null;
    this.trainerFacts = null;
    this.isOpen = false;
    this.autoOpenChecked = false;
  }

  setClientFacts(facts: ClientOnboardingFacts): void {
    this.facts = facts;
    this.checkAutoOpen();
  }

  setTrainerFacts(facts: TrainerOnboardingFacts): void {
    this.trainerFacts = facts;
    this.checkAutoOpen();
  }

  /** Si el horario guardado del entrenador tiene al menos una hora disponible. */
  hasAvailability(schedule: TrainerSchedule | null): boolean {
    return this.model.scheduleHasAvailability(schedule);
  }

  get isReady(): boolean {
    return this.facts !== null || this.trainerFacts !== null;
  }

  get steps(): OnboardingStep[] {
    if (this.trainerFacts) return this.model.trainerSteps(this.trainerFacts, this.state.seen);
    return this.facts ? this.model.clientSteps(this.facts, this.state.seen) : [];
  }

  get pendingCount(): number {
    return this.model.pendingCount(this.steps);
  }

  get doneCount(): number {
    return this.model.doneCount(this.steps);
  }

  get total(): number {
    return this.model.totalCount(this.steps);
  }

  open(): void {
    this.isOpen = true;
  }

  close(): void {
    this.isOpen = false;
    this.update({ ...this.state, dismissed: true });
  }

  markSeen(id: OnboardingStepId): void {
    if (this.state.seen.includes(id)) return;
    this.update({ ...this.state, seen: [...this.state.seen, id] });
  }

  /** Se abre sola una sola vez, con los primeros datos que llegan. */
  private checkAutoOpen(): void {
    if (this.autoOpenChecked) return;
    this.autoOpenChecked = true;
    this.isOpen = this.model.shouldAutoOpen(this.state, this.pendingCount);
  }

  private update(state: OnboardingState): void {
    this.state = state;
    if (this.key) this.store.save(this.key, state);
  }
}
