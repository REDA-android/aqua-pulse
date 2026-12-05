import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.resolve(__dirname, 'frontend'),
  envDir: __dirname,
  plugins: [react()],
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'leaflet',
      'lucide',
      'morphicons/react',
      'jspdf',
      '@vis.gl/react-google-maps',
      'firebase/app',
      'firebase/auth',
      'firebase/firestore',
      'recharts',
    ],
    exclude: ['maplibre-gl'],
  },
  build: {
    outDir: path.resolve(__dirname, 'frontend/dist'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          leaflet: ['leaflet'],
          recharts: ['recharts'],
          jspdf: ['jspdf'],
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
          gmaps: ['@vis.gl/react-google-maps'],
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: false,
  },
});
