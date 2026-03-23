import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production')
  },
  build: {
    outDir: '.generated-ui',
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: 'src/dashboard/ui/main.tsx',
      formats: ['iife'],
      name: 'NestEndpointsDashboard',
      fileName: () => 'dashboard.bundle.js'
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name?.endsWith('.css')) {
            return 'dashboard.bundle.css';
          }

          return '[name][extname]';
        }
      }
    }
  }
});
