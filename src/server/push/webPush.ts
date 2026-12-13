/**
 * Envío Web Push con WebCrypto, sin dependencias de Node: corre igual en la Edge Function
 * (Deno) y en las pruebas (Node). Cifra el contenido con aes128gcm (RFC 8188 y RFC 8291) y
 * firma la cabecera VAPID con ES256 (RFC 8292).
 *
 * Nunca registrar claves ni suscripciones: el endpoint y las claves del celular identifican
 * a la persona ante el servicio de push.
 */

/** Suscripción de un celular tal como la guarda push_subscriptions. */
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Claves VAPID en base64url: pública sin comprimir (65 bytes) y privada (32 bytes). */
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** Contacto del servidor para el servicio de push, `mailto:` o `https:`. */
  subject: string;
}

export interface PushRequest {
  url: string;
  init: { method: 'POST'; headers: Record<string, string>; body: Uint8Array<ArrayBuffer> };
}

const RECORD_SIZE = 4096;
const JWT_LIFETIME_SECONDS = 12 * 3600;
const encoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function copy(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return concat(bytes);
}

/** Clave pública P-256 sin comprimir: 0x04 + x (32) + y (32). */
function uncompressedPoint(value: string): Uint8Array<ArrayBuffer> {
  const bytes = base64UrlDecode(value);
  if (bytes.length !== 65 || bytes[0] !== 0x04) {
    throw new Error('Clave P-256 inválida');
  }
  return bytes;
}

function privateJwk(publicKey: string, privateKey: string): JsonWebKey {
  const point = uncompressedPoint(publicKey);
  return {
    kty: 'EC',
    crv: 'P-256',
    x: base64UrlEncode(point.slice(1, 33)),
    y: base64UrlEncode(point.slice(33, 65)),
    d: privateKey,
    ext: true,
  };
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', copy(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: copy(salt), info: copy(info) },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

export interface EncryptOptions {
  /** Solo para pruebas: claves ECDH del servidor y sal fijas (RFC 8291, apéndice A). */
  serverKeys?: { publicKey: string; privateKey: string };
  salt?: Uint8Array;
}

/**
 * Cifra el contenido para un celular en un solo registro aes128gcm.
 * Devuelve la cabecera (sal, tamaño de registro, clave pública del servidor) y el texto cifrado.
 */
export async function encryptPayload(
  plaintext: Uint8Array,
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  options: EncryptOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = uncompressedPoint(target.p256dh);
  const authSecret = base64UrlDecode(target.auth);
  const salt = options.salt ? copy(options.salt) : crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));

  let serverPrivate: CryptoKey;
  let serverPublic: Uint8Array<ArrayBuffer>;
  if (options.serverKeys) {
    serverPrivate = await crypto.subtle.importKey(
      'jwk',
      privateJwk(options.serverKeys.publicKey, options.serverKeys.privateKey),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );
    serverPublic = uncompressedPoint(options.serverKeys.publicKey);
  } else {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair;
    serverPrivate = pair.privateKey;
    serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  }

  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, serverPrivate, 256),
  );

  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, serverPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);

  // Un solo registro: el texto termina con el delimitador 0x02 de último registro
  const padded = concat(plaintext, new Uint8Array([0x02]));
  if (padded.length + 16 + 86 > RECORD_SIZE) {
    throw new Error('Aviso demasiado largo');
  }
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, padded));

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, RECORD_SIZE);
  return concat(salt, recordSize, new Uint8Array([serverPublic.length]), serverPublic, ciphertext);
}

/** Cabecera Authorization VAPID para el servicio de push del endpoint. */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, now: Date): Promise<string> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = base64UrlEncode(
    encoder.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(now.getTime() / 1000) + JWT_LIFETIME_SECONDS,
        sub: keys.subject,
      }),
    ),
  );
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    privateJwk(keys.publicKey, keys.privateKey),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  // WebCrypto devuelve la firma como r || s (64 bytes), el formato de JOSE
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, encoder.encode(`${header}.${payload}`)),
  );
  return `vapid t=${header}.${payload}.${base64UrlEncode(signature)}, k=${keys.publicKey}`;
}

export interface BuildOptions {
  now: Date;
  /** Segundos que el servicio guarda el aviso si el celular está apagado. */
  ttlSeconds?: number;
}

/** Petición lista para fetch hacia el servicio de push del celular. */
export async function buildPushRequest(
  target: PushTarget,
  payload: string,
  keys: VapidKeys,
  options: BuildOptions,
): Promise<PushRequest> {
  const url = new URL(target.endpoint);
  if (url.protocol !== 'https:') {
    throw new Error('El servicio de push debe usar https');
  }
  const body = await encryptPayload(encoder.encode(payload), target);
  return {
    url: target.endpoint,
    init: {
      method: 'POST',
      headers: {
        Authorization: await vapidAuthorization(target.endpoint, keys, options.now),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(options.ttlSeconds ?? 3600),
        Urgency: 'high',
      },
      body,
    },
  };
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Envía un push con fetch y devuelve solo el código HTTP; nunca lee ni registra la respuesta. */
export function createPushSender(keys: VapidKeys, fetchFn: FetchLike, now: () => Date = () => new Date()) {
  return async (target: PushTarget, payload: string): Promise<{ status: number }> => {
    const request = await buildPushRequest(target, payload, keys, { now: now() });
    const response = await fetchFn(request.url, request.init);
    await response.body?.cancel();
    return { status: response.status };
  };
}
