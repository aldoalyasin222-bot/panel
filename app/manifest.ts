import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Nexray — Panel Server Node.js & Python Self-Host',
    short_name: 'Nexray',
    description:
      'Kelola, pantau, dan jalankan server Node.js serta Python secara real-time secara self-host.',
    start_url: '/',
    icons: ['192x192', '512x512'].map((sizes) => ({
      src: 'https://files.catbox.moe/mel2kc.webp', sizes, type: 'image/webp',
    })),
    display: 'standalone',
    background_color: '#09090B',
    theme_color: '#09090B',
    lang: 'id',
  };
}
