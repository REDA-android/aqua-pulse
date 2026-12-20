import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.resolve(__dirname, 'frontend'),
  envDir: __dirname,
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom', 'three'],
  },
  optimizeDeps: {
    entries: [
      'index.html',
      'src/components/Globe3DLayer.tsx',
      'src/components/ThreePlanetaryStudio.tsx',
      'src/components/ThreeUrbanCityStudio.tsx',
    ],
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'leaflet',
      'lucide',
      'lucide-react',
      'glisse',
      'motion',
      'motion/react',
      'dompurify',
      'morphicons/react',
      'jspdf',
      '@vis.gl/react-google-maps',
      'firebase/app',
      'firebase/auth',
      'firebase/firestore',
      'recharts',
      'three',
      'three/addons/controls/OrbitControls.js',
      'three/addons/environments/RoomEnvironment.js',
      'three/addons/exporters/GLTFExporter.js',
      '3d-tiles-renderer',
      '@deck.gl/core',
      '@deck.gl/layers',
      '@deck.gl/mapbox',
      '@turf/turf',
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
          three: ['three', '3d-tiles-renderer'],
          deckgl: ['@deck.gl/core', '@deck.gl/layers', '@deck.gl/mapbox'],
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
