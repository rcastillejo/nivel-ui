/** "1 sesión" / "2 sesiones": el plural lleva "es" sobre "sesión" sin conservar la tilde. */
export function sessionsLabel(count: number): string {
  return count === 1 ? `${count} sesión` : `${count} sesiones`;
}

/**
 * Horas que suman las franjas de 30 minutos que marca el entrenador: "1 hora", "1,5 horas".
 * Media hora lleva coma decimal, como se escribe en español.
 */
export function hoursLabel(slots: number): string {
  const hours = slots / 2;
  const text = Number.isInteger(hours) ? String(hours) : String(hours).replace('.', ',');
  return hours === 1 ? `${text} hora` : `${text} horas`;
}
