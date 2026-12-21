import process from 'node:process'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

const PRODUCTION_BACKEND_ORIGIN = 'https://pillsafe-qwem.onrender.com'
const LOCAL_BACKEND_ORIGIN = 'http://127.0.0.1:5000'

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const proxyTarget =
    env.VITE_DEV_PROXY_TARGET ||
    (mode === 'production' ? PRODUCTION_BACKEND_ORIGIN : LOCAL_BACKEND_ORIGIN)

  if (command === 'build' && !process.env.VITE_API_BASE_URL && !env.VITE_API_BASE_URL) {
    process.env.VITE_API_BASE_URL = `${PRODUCTION_BACKEND_ORIGIN}/api/v1`
  }

  return {
    devtools: {
      apply: 'serve',
    },
    plugins: [
      react(),
      tailwindcss(),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined
            if (id.includes('recharts') || id.includes('d3-') || id.includes('victory-vendor')) {
              return 'charts-vendor'
            }
            if (id.includes('@supabase')) {
              return 'supabase-vendor'
            }
            if (id.includes('react-router') || id.includes('react-dom') || id.includes('/react/')) {
              return 'react-vendor'
            }
            return undefined
          },
        },
      },
    },
    server: {
      host: true,
      port: 5173,
      allowedHosts: ['localhost', '127.0.0.1'],
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
          secure: true,
        },
      },
    },
  }
})
