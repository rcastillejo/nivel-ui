'use client';

import React, { useEffect, useRef } from 'react';
import type { OnboardingStep, OnboardingStepStatus } from '@/core/types';

interface OnboardingGuideProps {
  steps: OnboardingStep[];
  pendingCount: number;
  doneCount: number;
  total: number;
  /** false mientras cargan los datos: el acceso no muestra un número que luego cambie. */
  isReady: boolean;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onAction: (step: OnboardingStep) => void;
}

const STATUS_LABEL: Record<OnboardingStepStatus, string> = {
  done: 'Hecho',
  pending: 'Pendiente',
  blocked: 'En espera',
  info: 'Información',
};

const STATUS_STYLE: Record<OnboardingStepStatus, string> = {
  done: 'bg-green-50 text-green-700',
  pending: 'bg-blue-50 text-blue-700',
  blocked: 'bg-amber-50 text-amber-800',
  info: 'bg-gray-100 text-gray-700',
};

function toggleLabel(isReady: boolean, pendingCount: number): string {
  if (!isReady) return 'Primeros pasos';
  if (pendingCount === 0) return 'Primeros pasos · todo listo';
  return `Primeros pasos · ${pendingCount} ${pendingCount === 1 ? 'pendiente' : 'pendientes'}`;
}

function StepIcon({ status }: { status: OnboardingStepStatus }) {
  if (status === 'done') {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-green-600 text-white" aria-hidden="true">
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
        </svg>
      </span>
    );
  }
  return (
    <span
      className={`h-7 w-7 shrink-0 rounded-full border-2 ${status === 'pending' ? 'border-blue-600' : 'border-gray-300'}`}
      aria-hidden="true"
    />
  );
}

/**
 * Guía de primeros pasos (PRD guia-primeros-pasos): un acceso fijo que dice cuántos pasos
 * faltan y, al abrirlo, la lista de pasos con su estado y un botón para hacer cada uno.
 */
export function OnboardingGuide({
  steps,
  pendingCount,
  doneCount,
  total,
  isReady,
  isOpen,
  onOpen,
  onClose,
  onAction,
}: OnboardingGuideProps) {
  const toggleRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(false);

  // Al abrir, el foco va al título; al cerrar, vuelve al acceso
  useEffect(() => {
    if (isOpen && !wasOpen.current) {
      titleRef.current?.focus({ preventScroll: true });
    } else if (!isOpen && wasOpen.current) {
      toggleRef.current?.focus({ preventScroll: true });
    }
    wasOpen.current = isOpen;
  }, [isOpen]);

  const progress = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  return (
    <div className="bg-white rounded-xl shadow-lg mb-6" data-testid="onboarding-guide">
      <button
        ref={toggleRef}
        type="button"
        data-testid="onboarding-toggle"
        aria-expanded={isOpen}
        aria-controls={isOpen ? 'onboarding-panel' : undefined}
        onClick={isOpen ? onClose : onOpen}
        className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-xl px-4 py-3 text-left font-semibold text-gray-900 hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 sm:px-6"
      >
        <span className="min-w-0">{toggleLabel(isReady, pendingCount)}</span>
        <svg
          className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <section
          id="onboarding-panel"
          aria-labelledby="onboarding-title"
          className="border-t border-gray-100 px-4 pb-4 pt-4 sm:px-6 sm:pb-6"
        >
          <h2 id="onboarding-title" ref={titleRef} tabIndex={-1} className="text-xl font-bold text-gray-900 focus:outline-none">
            Primeros pasos
          </h2>
          <p className="mt-1 text-sm text-gray-600" aria-live="polite">
            {doneCount} de {total} listos
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
            <div className="h-full rounded-full bg-green-600 transition-all" style={{ width: `${progress}%` }} />
          </div>

          <ol className="mt-4 space-y-3">
            {steps.map(step => (
              <li
                key={step.id}
                data-testid={`onboarding-step-${step.id}`}
                className="flex gap-3 rounded-lg border border-gray-100 p-3"
              >
                <StepIcon status={step.status} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="font-semibold text-gray-900">{step.title}</p>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[step.status]}`}>
                      {STATUS_LABEL[step.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-gray-600">{step.description}</p>
                  {step.action !== 'none' && step.actionLabel && (
                    <button
                      type="button"
                      onClick={() => onAction(step)}
                      className={`mt-2 min-h-[44px] rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        step.status === 'done'
                          ? 'border border-gray-300 text-gray-700 hover:bg-gray-50'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      {step.actionLabel}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>

          <button
            type="button"
            onClick={onClose}
            className="mt-4 min-h-[44px] text-sm font-medium text-gray-600 hover:text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            Cerrar guía
          </button>
        </section>
      )}
    </div>
  );
}
