import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 키 골드(`--key`·`--key-strong`)는 PK·강조 전용이다. 경고는 `--warning` 을 쓴다 — 같은 금색을 쓰면
 * 금색 아이콘을 보고 「키인가, 문제인가」를 모양으로만 가려야 한다. 쓸 수 있는 자리는 파일 단위로 정한다.
 * 새 자리가 필요하면 아래 목록을 고치고 그 쓰임이 경고가 아닌지 먼저 본다.
 *
 * ⚠️ 보지 않는 것: `.ts/.tsx` 의 유틸리티 클래스(`text-key` 류)만 훑는다. `var(--key)`(인라인 `style`,
 * 임의값 `[color:var(--key)]`)와 `.css` 파일, 테스트 파일은 보지 않는다 — 그 자리에 키 골드를 쓰면 이
 * 테스트는 통과한다. 통과가 「경고에 키 골드를 쓰지 않았다」는 보증은 아니다.
 */
const KEY_ALLOWED = ['pages/admin.tsx', 'editor/history-view.tsx'] // 역할 배지·출처 배지(강조)
const KEY_STRONG_ALLOWED = ['editor/column-marks.tsx'] // PK 아이콘

const SRC = resolve(import.meta.dirname, '..')
const KEY = /\b[a-z]+-key(?!-strong)\b/g
const KEY_STRONG = /\b[a-z]+-key-strong\b/g

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return sources(p)
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) ? [p] : []
  })
}

function usages(re: RegExp): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const file of sources(SRC)) {
    const hits = readFileSync(file, 'utf8').match(re)
    if (hits) out[relative(SRC, file).split('\\').join('/')] = [...new Set(hits)]
  }
  return out
}

describe('키 골드 토큰의 사용처', () => {
  it('key 계열 클래스는 허용한 파일에만 있다', () => {
    const files = Object.keys(usages(KEY)).sort()
    expect(files).toEqual([...KEY_ALLOWED].sort())
  })

  it('key-strong 은 PK 아이콘에만 쓴다', () => {
    expect(Object.keys(usages(KEY_STRONG)).sort()).toEqual(KEY_STRONG_ALLOWED)
  })

  it('훑는 범위가 비어 있지 않다 — 경로가 틀리면 위 두 단언이 빈 목록끼리 통과한다', () => {
    expect(sources(SRC).length).toBeGreaterThan(100)
    expect(usages(KEY)['pages/admin.tsx']).toEqual(expect.arrayContaining(['bg-key', 'border-key']))
  })
})
