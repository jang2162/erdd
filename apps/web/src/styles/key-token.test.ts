import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 키 금색(`--key-strong`)은 PK 아이콘 전용이다. 경고는 `--ui-warn-text` 를 쓴다 — 같은 금색을 쓰면
 * 금색 아이콘을 보고 「키인가, 문제인가」를 모양으로만 가려야 한다.
 *
 * ⚠️ 보지 않는 것: `.ts/.tsx` 의 유틸리티 클래스(`text-key-strong` 류)만 훑는다. 인라인 `style` 이나 임의값의
 * `var(--key-strong)`, `.css` 파일, 테스트 파일은 보지 않는다.
 */
const KEY_STRONG_ALLOWED = ['editor/column-marks.tsx']

const SRC = resolve(import.meta.dirname, '..')
const KEY_STRONG = /\b[a-z]+-key-strong\b/

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return sources(p)
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) ? [p] : []
  })
}

describe('키 금색의 사용처', () => {
  it('key-strong 은 PK 아이콘에만 쓴다', () => {
    const files = sources(SRC)
      .filter((f) => KEY_STRONG.test(readFileSync(f, 'utf8')))
      .map((f) => relative(SRC, f).split('\\').join('/'))
    expect(files).toEqual(KEY_STRONG_ALLOWED)
  })
})
