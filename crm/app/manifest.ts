import type {MetadataRoute} from 'next';
import {appPath, BASE_PATH} from '@/lib/base-path';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: BASE_PATH, name: 'Воронка HR', short_name: 'Воронка HR',
    description: 'Кандидаты, задачи, вакансии и команда в одном приложении', lang: 'ru',
    start_url: BASE_PATH, scope: BASE_PATH, display: 'standalone',
    background_color: '#f5f8ff', theme_color: '#2563eb', categories: ['business','productivity'],
    icons: [
      {src: appPath('/icons/icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any'},
      {src: appPath('/icons/icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any'},
      {src: appPath('/icons/icon-maskable-512.png'), sizes: '512x512', type: 'image/png', purpose: 'maskable'},
    ],
  };
}
