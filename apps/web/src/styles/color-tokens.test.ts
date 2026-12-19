import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(import.meta.dirname, '..')
const CSS = readFileSync(join(import.meta.dirname, 'globals.css'), 'utf8')
const WHITE = '#ffffff'

function token(name: string): string {
  const hit = CSS.match(new RegExp(`^\\s*--${name}: (#[0-9a-f]{6});`, 'm'))
  if (!hit) throw new Error(`globals.css 에 --${name} 이 없다`)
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

/** [앞, 뒤]. 글자는 4.5:1, 초점 테두리·아이콘은 3:1 이상이어야 한다. */
const TEXT: [string, string][] = [
  ['primary-foreground', 'primary'],
  ['primary-foreground', 'primary-hover'],
  ['primary-foreground', 'primary-active'],
  ...['card', 'background', 'secondary', 'selected'].flatMap((bg): [string, string][] => [
    ['foreground', bg],
    ['muted-foreground', bg],
    ['primary-ink', bg],
  ]),
  ['destructive', 'card'],
  ['destructive', 'background'],
  ['warning', 'card'],
  ['warning', 'background'],
  ['warning', 'warning-bg'],
  ['muted-foreground', 'warning-bg'],
]
const GRAPHIC: [string, string][] = [
  ...['card', 'background', 'secondary', 'selected'].map((bg): [string, string] => ['ring', bg]),
  ['primary', 'background'],
  ['key-strong', 'selected'],
  ['key-strong', 'warning-bg'],
  ['warning', 'selected'],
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
  it('로고 기본색과 짙은 색을 그대로 쓴다', () => {
    const logo = readFileSync(join(SRC, 'assets/logo-light.svg'), 'utf8').toLowerCase()
    expect(logo).toContain(token('primary'))
    expect(logo).toContain(token('primary-active'))
  })

  it('글자와 테두리에는 채움용 primary 를 쓰지 않는다 — 로고색은 얇으면 회색으로 읽힌다', () => {
    expect(filesWith(/\b(text|ring)-primary(?![-\w])/)).toEqual([])
    expect(filesWith(/var\(--(color-)?primary\)/)).toEqual([])
    // 켜진 토글은 면을 채우므로 테두리도 같은 색이다.
    expect(filesWith(/\bborder-primary(?![-\w])/)).toEqual(['editor/edit-panel.tsx'])
  })

  it('초점 테두리에 투명도를 주지 않는다 — 3:1 밑으로 내려간다', () => {
    expect(filesWith(/\b(ring|outline)-ring\//)).toEqual([])
  })

  it('Tailwind 기본 팔레트 색을 직접 쓰지 않는다', () => {
    const palette =
      'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
    expect(filesWith(new RegExp(`-(${palette})-\\d{2,3}\\b`))).toEqual([])
  })

  it('`dark:` 는 OS 설정이 아니라 `.dark` 클래스를 따른다 — 어두운 테마가 없다', () => {
    expect(CSS).toContain('@custom-variant dark (&:is(.dark *));')
  })
})
