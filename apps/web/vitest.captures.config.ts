import { defineConfig } from 'vitest/config'

// `pnpm captures` 만 쓴다. 시험이 아니라 화면을 찍는 스크립트다(docs/guides/captures.md).
export default defineConfig({
  test: {
    include: ['e2e/captures.ts'],
    testTimeout: 180_000,
    hookTimeout: 60_000,
    // 웹 캡처의 경고는 `console.warn` 이다. 에이전트가 돌리면 기본 리포터가 통과한 시험의 출력을 숨긴다.
    reporters: ['default'],
  },
})
