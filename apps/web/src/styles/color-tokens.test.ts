import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(import.meta.dirname, '..')
const read = (name: string) => readFileSync(join(import.meta.dirname, name), 'utf8')
const CSS = read('brand.css') + read('globals.css')
const WHITE = '#ffffff'

/** 앱의 색. 앞 이름 없이 부르면 `--ui-*` 다. */
function token(name: string): string {
  const variable = name === 'key-strong' ? '--key-strong' : `--ui-${name}`
  const hit = CSS.match(new RegExp(`^\\s*${variable}: (#[0-9a-f]{6});`, 'm'))
  if (!hit) throw new Error(`brand.css·globals.css 에 ${variable} 이 없다`)
  return hit[1]!
}

/** WCAG 2 상대 휘도와 대비. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * [앞, 뒤]. 글자는 4.5:1, 아이콘·선·초점은 3:1 이상이어야 한다. ui 부품 안의 조합은 ui 가 지킨다 — 여기는 앱이
 * 직접 그리는 자리(캔버스 노드·관계선, 왼쪽 목록, 컬럼 행)의 조합이다.
 */
const SURFACES = ['card', 'bg', 'sunken', 'accent-soft']
const TEXT: [string, string][] = [
  ...SURFACES.flatMap((bg): [string, string][] => [
    ['fg', bg],
    ['muted', bg],
    ['accent-text', bg],
  ]),
  ['muted', 'warn-soft'],
  ['warn-text', 'card'],
  ['warn-text', 'warn-soft'],
]
const GRAPHIC: [string, string][] = [
  ...SURFACES.map((bg): [string, string] => ['focus', bg]),
  ['control', 'card'],
  ['control', 'bg'],
  ['warn-text', 'accent-soft'],
  ['key-strong', 'card'],
  ['key-strong', 'warn-soft'],
  ['key-strong', 'accent-soft'],
]

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return sources(p)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : []
  })
}
function filesWith(re: RegExp): string[] {
  return sources(SRC)
    .filter((f) => re.test(readFileSync(f, 'utf8')))
    .map((f) => relative(SRC, f))
}

describe('색 토큰의 대비', () => {
  it.each(TEXT)('글자 %s / %s 는 4.5:1 이상이다', (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5)
  })

  it.each(GRAPHIC)('초점·아이콘·단추 %s / %s 는 3:1 이상이다', (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(3)
  })

  it('계산이 맞다 — 검정과 흰색은 21:1 이다', () => {
    expect(contrast('#000000', WHITE)).toBeCloseTo(21, 5)
  })
})

describe('색 토큰의 쓰임', () => {
  it('강조색은 로고 기본색이다', () => {
    const logo = readFileSync(join(SRC, 'assets/logo-light.svg'), 'utf8').toLowerCase()
    expect(logo).toContain(token('accent'))
  })

  it('고른 관계선은 안 고른 관계선과 밝기로도 갈린다', () => {
    expect(contrast(token('accent-text'), token('control'))).toBeGreaterThan(1.8)
  })

  it('Tailwind 기본 팔레트 색을 직접 쓰지 않는다', () => {
    const palette =
      'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
    expect(filesWith(new RegExp(`-(${palette})-\\d{2,3}\\b`))).toEqual([])
  })

  it('`dark:` 를 쓰지 않는다 — 라이트로 고정한 앱에서 OS 가 어두운 사람에게만 색이 섞인다', () => {
    expect(filesWith(/\bdark:/)).toEqual([])
  })
})
