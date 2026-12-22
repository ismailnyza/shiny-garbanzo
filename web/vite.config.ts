import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the API is proxied, so the backend needs
// FRONTEND_BASE_URL=http://localhost:3000.
const proxy = {
  '/api': 'http://localhost:8080',
  '/ws': { target: 'ws://localhost:8080', ws: true },
}

export default defineConfig({
  plugins: [react()],
  server: { port: 3000, strictPort: true, proxy },
  preview: { port: 3000, strictPort: true, proxy },
})
