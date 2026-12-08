import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { templateDevServer } from '@playlister/templates/vite'

const API_PORT = process.env.PORT || '8080'
const API_TARGET = `http://127.0.0.1:${API_PORT}`

export default defineConfig({
  plugins: [react(), templateDevServer()],
  server: {
    watch: { ignored: ['**/output/**', '**/tmp/**'] },
    proxy: {
      '/api': { target: API_TARGET, ws: true, changeOrigin: true },
      '/output': { target: API_TARGET, changeOrigin: true },
    },
  },
})
