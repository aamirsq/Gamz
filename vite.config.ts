import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  return {
    // Relative URLs work on GitHub Pages (/Gamz/), on a root domain, and inside the Android app.
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        // The Android app ships its own files, so a service worker would only serve stale ones after an update.
        disable: mode === 'android',
        registerType: 'autoUpdate',
        manifest: {
          id: './',
          name: 'Rescue 1122: Rush Hour',
          short_name: 'Rescue 1122',
          description:
            'Emergency ambulance, air chopper, drone & Edhi 115 Turbo racing across Islamabad, Lahore, and Karachi.',
          theme_color: '#059669',
          background_color: '#0b1118',
          display: 'standalone',
          orientation: 'portrait',
          start_url: './',
          scope: './',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // Covers every asset. Also listing files in includeAssets adds them twice, which crashes the worker.
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // public/assets/aistudio holds design references. They stay in the repo but are not part of the game.
      {
        name: 'leave-out-design-references',
        apply: 'build',
        enforce: 'pre',
        writeBundle(): void {
          fs.rmSync(path.resolve(__dirname, 'dist/assets/aistudio'), { recursive: true, force: true });
        },
      },
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
