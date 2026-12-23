import path from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { erddVersion } from './erdd-version'

export default defineConfig({
  plugins: [react()],
  define: { __ERDD_VERSION__: JSON.stringify(erddVersion()) },
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    // 표·대화상자가 많은 화면은 부하가 걸린 컴퓨터의 jsdom 에서 기본 5초를 넘는다(test-setup.ts 의 asyncUtilTimeout 과 한 쌍).
    testTimeout: 15_000,
  },
})
