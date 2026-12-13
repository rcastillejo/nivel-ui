import type { MetadataRoute } from 'next';

// Manifest de la app instalable. En iPhone los avisos push solo llegan si la app
// se abre desde el ícono de inicio (iOS 16.4+).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Nivel Gym',
    short_name: 'Nivel',
    description: 'Reservas de Nivel Gym',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    lang: 'es',
    background_color: '#ffffff',
    theme_color: '#2563eb',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
