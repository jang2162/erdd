import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTRPCClient } from '@trpc/client'
import type { AppRouter } from '@erdd/server/src/router.js'
import { requestFailure } from './request-failure.js'
import { trpcLink } from './trpc.js'

afterEach(() => vi.unstubAllGlobals())

const html = (status: number) => async () =>
  new Response('<html>', { status, headers: { 'content-type': 'text/html' } })
const json = (httpStatus: number) => async () =>
  new Response(JSON.stringify([{ error: { code: -1, message: 'x', data: { httpStatus } } }]), {
    status: httpStatus,
    headers: { 'content-type': 'application/json' },
  })

describe('requestFailure', () => {
  it.each([
    ['연결 실패', () => Promise.reject(new TypeError('Failed to fetch')), 'unreachable'],
    ['시간 초과', () => Promise.reject(new DOMException('t', 'TimeoutError')), 'unreachable'],
    ['서버가 재시작하는 동안의 프록시', html(502), 'unreachable'],
    ['프록시의 크기 제한', html(413), 'rejected'], // 다시 보내도 같다
    ['서버 오류', json(500), 'internal'],
    ['DB 가 아직 안 뜬 서버', json(503), 'unreachable'],
    ['로그인 끝남', json(401), 'denied'],
    ['권한 없음', json(403), 'denied'],
    ['볼 수 없는 프로젝트', json(404), 'denied'],
    ['거절', json(400), 'rejected'],
  ] as const)('%s', async (_name, fetch, expected) => {
    vi.stubGlobal('fetch', vi.fn(fetch))
    const client = createTRPCClient<AppRouter>({ links: [trpcLink()] })
    const err = await client.org.list.query().catch((e: unknown) => e)
    expect(requestFailure(err)).toBe(expected)
  })
})
