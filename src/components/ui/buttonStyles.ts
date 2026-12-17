/**
 * Estilos comunes de los botones de acción, para que todas las pantallas se vean igual:
 * - principal: azul, la acción que el usuario viene a hacer (reservar, guardar, iniciar sesión),
 * - secundario: borde gris, la alternativa (volver, cerrar sesión, cancelar sin borrar nada),
 * - peligro: rojo, la acción que borra o cancela algo.
 * El verde queda para estados (hecho, disponible), no para botones.
 * Se combinan con clases de posición: `${buttonPrimary} w-full`.
 */
/** Tamaño, esquinas y foco comunes; para botones con colores propios (Activar avisos). */
export const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

export const buttonPrimary = `${buttonBase} bg-blue-600 text-white hover:bg-blue-700 focus-visible:ring-blue-500`;

export const buttonSecondary = `${buttonBase} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 focus-visible:ring-blue-500`;

export const buttonDanger = `${buttonBase} bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500`;

/** Peligro sin relleno: abre una confirmación antes de borrar o cancelar (Cancelar una cita). */
export const buttonDangerOutline = `${buttonBase} border border-red-300 bg-white text-red-700 hover:bg-red-50 focus-visible:ring-red-500`;

/** Botón de texto (Reprogramar, Volver): área de toque de 36px sin mover el diseño. */
export const textAction =
  'inline-flex items-center -my-2 py-2 font-medium rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

/** Botón × para cerrar ventanas: 40x40px para tocar con el dedo. */
export const closeIconButton =
  'inline-flex h-10 w-10 -m-2 shrink-0 items-center justify-center rounded-full text-2xl leading-none text-gray-500 ' +
  'hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';
