import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// En desarrollo, las llamadas a /api se reenvían al backend (así no hay problemas de CORS).
export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // permite abrir la app desde el celular en la misma red Wi-Fi (RNF-07)
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
})
