import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'openCalory',
    short_name: 'openCalory',
    description: 'Offline-first, adherence-neutral calorie & macro tracking PWA',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'portrait-primary',
    categories: ['health', 'fitness', 'food'],
    background_color: '#09090b',
    theme_color: '#09090b',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-192-maskable.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    screenshots: [
      {
        src: '/screenshots/desktop-home.png',
        sizes: '2160x1350',
        type: 'image/png',
        form_factor: 'wide',
        label: 'openCalory Desktop Dashboard',
      },
      {
        src: '/screenshots/mobile-home.png',
        sizes: '780x1688',
        type: 'image/png',
        form_factor: 'narrow',
        label: 'openCalory Mobile Dashboard',
      },
    ],
    share_target: {
      action: '/log',
      method: 'GET',
      params: {
        title: 'title',
        text: 'text',
        url: 'url',
      },
    },
    shortcuts: [
      {
        name: 'Log Meal',
        short_name: 'Log',
        url: '/log',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Trends & Analytics',
        short_name: 'Trends',
        url: '/trends',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Recipes',
        short_name: 'Recipes',
        url: '/recipes',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Settings',
        short_name: 'Settings',
        url: '/settings',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
    ],
  };
}
