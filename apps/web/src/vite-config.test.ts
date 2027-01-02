import { describe, expect, it } from 'vitest'
import config from '../vite.config'
import { CLI_VERSION } from '@/testing/cli-version'

/**
 * 웹 테스트는 vitest.config.ts 의 define 만 거친다. vite.config.ts 에서 define 이 빠지면 빌드는
 * 통과하고 번들에 `__ERDD_VERSION__` 식별자가 그대로 남아 런타임에 ReferenceError 로 헤더가 죽는다 —
 * 그 설정은 여기서만 잠긴다.
 */
describe('vite.config', () => {
  it('빌드에도 @erdd/cli 버전을 __ERDD_VERSION__ 으로 주입한다', () => {
    expect(config.define?.__ERDD_VERSION__).toBe(JSON.stringify(CLI_VERSION))
  })

  // 빠뜨리면 개발 서버가 그 주소에 `index.html` 을 준다. 화면은 JSON 이 아니라며 이유 없이 실패한다.
  it('개발 서버가 서버의 주소를 모두 넘긴다', () => {
    expect(Object.keys(config.server?.proxy ?? {})).toEqual(
      expect.arrayContaining(['/api', '/trpc', '/ws']),
    )
  })
})
