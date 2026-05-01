import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: { outDir: '../public' },
  server: {
    proxy: {
      '/api': 'http://localhost:3001'
    }
  }
})
