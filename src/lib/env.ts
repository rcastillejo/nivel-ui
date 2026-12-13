export function isProductionEnvironment(): boolean {
  return process.env.NODE_ENV === 'production';
}

/** Clave pública VAPID de los avisos push; sin ella la app no ofrece activar avisos. */
export function getVapidPublicKey(): string | null {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  return key ? key : null;
}
