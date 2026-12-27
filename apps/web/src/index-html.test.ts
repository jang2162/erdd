import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 초대·재설정 링크는 토큰을 **페이지 경로에** 담는다(`/invite/:token`). 기본 정책
 * `strict-origin-when-cross-origin` 아래에서 이 문서가 보내는 동일 출처 요청에는 전체 URL이
 * `Referer`로 붙으므로, nginx 표준 combined 로그의 `$http_referer`에 `/trpc` 요청 한 줄마다
 * 평문 토큰이 함께 남는다 — `peek`을 mutation으로 둔 조치(auth-links.md 「`peek` 도 mutation(POST)이다」)가 절반 무력화된다.
 *
 * jsdom은 fetch에 `Referer`를 세팅하지 않아 **헤더 자체는 테스트로 재현할 수 없다.**
 * 태그가 사라지는 것만 여기서 잡고, 실제 헤더는 브라우저 스모크에서 확인한다.
 */
describe('index.html', () => {
  it('turns the referrer off for the whole document', () => {
    const html = readFileSync(path.resolve(import.meta.dirname, '../index.html'), 'utf8')
    expect(html).toMatch(/<meta\s+name="referrer"\s+content="no-referrer"\s*\/?>/)
  })
})

/**
 * 서버와 `erdd serve` 는 없는 경로에 `index.html` 을 200 으로 준다. 아이콘 파일의 이름이 어긋나도
 * 404 가 나지 않고 탭 아이콘만 조용히 빠지므로, 링크가 가리키는 파일이 있는지를 여기서 본다.
 */
describe('index.html 의 아이콘', () => {
  const html = readFileSync(path.resolve(import.meta.dirname, '../index.html'), 'utf8')
  const icons = [
    ...html.matchAll(/<link\s+rel="(icon|apple-touch-icon|manifest)"[^>]*?href="([^"]+)"/g),
  ].map(([, rel, href]) => ({ rel, href: href! }))

  it('파비콘, apple-touch-icon, 매니페스트를 건다', () => {
    expect(icons).toEqual([
      { rel: 'icon', href: '/favicon.ico' },
      { rel: 'icon', href: '/favicon-96x96.png' },
      { rel: 'icon', href: '/favicon.svg' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'manifest', href: '/app.webmanifest' },
    ])
  })

  it('가리키는 파일이 public/ 이나 묶을 때 내는 brand/favicon/ 에 있다', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(import.meta.dirname, '../public/app.webmanifest'), 'utf8'),
    ) as { icons: { src: string }[] }
    const missing = [...icons.map((i) => i.href), ...manifest.icons.map((i) => i.src)].filter(
      (href) =>
        !['public', 'brand/favicon'].some((dir) =>
          existsSync(path.join(import.meta.dirname, '..', dir, href)),
        ),
    )
    expect(missing).toEqual([])
  })
})
