import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTRPCClient } from '@trpc/client'
import type { AppRouter } from '@erdd/server/src/router.js'
import { MAX_BATCH_URL_LENGTH, trpcLink } from './trpc.js'

const ID = '018f6b0e-0000-7000-8000-0000000000aa'

function stubFetch(): string[] {
  const urls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      urls.push(url)
      const count = new URL(url, 'http://localhost').pathname.split(',').length
      return new Response(JSON.stringify(Array.from({ length: count }, () => ({ result: {} }))), {
        headers: { 'content-type': 'application/json' },
      })
    }),
  )
  return urls
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('trpcLink', () => {
  it('묶은 주소가 상한을 넘으면 요청을 나눈다', async () => {
    const urls = stubFetch()
    const client = createTRPCClient<AppRouter>({ links: [trpcLink()] })
    await Promise.all(
      Array.from({ length: 60 }, () => client.org.members.list.query({ orgId: ID })),
    )
    expect(urls.length).toBeGreaterThan(1)
    for (const url of urls) expect(url.length).toBeLessThanOrEqual(MAX_BATCH_URL_LENGTH)
  })

  // 하나가 상한을 넘으면 링크가 나누지 못하고 「Input is too big」 로 거절한다.
  it('가장 긴 조회(한글 200자 검색)는 거절되지 않는다', async () => {
    const urls = stubFetch()
    const client = createTRPCClient<AppRouter>({ links: [trpcLink()] })
    await client.resource.items.page.query({
      libraryId: ID,
      kind: 'customField',
      query: '가'.repeat(200),
      offset: 1_000_000,
      limit: 200,
    })
    expect(urls).toHaveLength(1)
  })
})
