/** "1 sesión" / "2 sesiones": el plural lleva "es" sobre "sesión" sin conservar la tilde. */
export function sessionsLabel(count: number): string {
  return count === 1 ? `${count} sesión` : `${count} sesiones`;
}
