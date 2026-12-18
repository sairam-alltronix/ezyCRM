import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

const src = fileURLToPath(new URL('./src', import.meta.url))
const nodeModules = fileURLToPath(new URL('./node_modules', import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],

  resolve: {
    alias: [
      { find: '@', replacement: src },
      { find: 'lucide-react-upstream', replacement: `${nodeModules}/lucide-react/dist/esm/lucide-react.js` },
      { find: 'lucide-react', replacement: `${src}/lib/lucide-react.tsx` },
      { find: 'recharts-upstream', replacement: `${nodeModules}/recharts/es6/index.js` },
      { find: 'recharts', replacement: `${src}/lib/recharts.tsx` }
    ]
  },

  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://127.0.0.1:8002',
        changeOrigin: true
      }
    }
  },

  build: {
    outDir: 'dist',
    // Do not publish the application's source maps on the public production site.
    sourcemap: false
  }
})
