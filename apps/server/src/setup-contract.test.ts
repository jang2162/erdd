import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { checkSetupContract } from '@sillplate/testing/setup-contract'
import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from './cli.js'
import { createScratchDb, type ScratchDb } from './testing/db.js'
import { TEST_AUTH } from './testing/helpers.js'

/**
 * tRPC 의 401 은 계약의 모양(problem+json)이 아니라 `error.data.problem` 에 같은 것을 담는다. 그 한 가지만 옮기고 나머지는 그대로
 * 흘려, 계약의 검사가 진짜 `/trpc` 주소를 지나게 한다.
 */
function relayTo(target: string): Server {
  return createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const { connection: _c, 'content-length': _l, ...headers } = req.headers
    const answer = await fetch(target + req.url, {
      method: req.method!,
      headers: headers as Record<string, string>,
      ...(req.method === 'GET' ? {} : { body: Buffer.concat(chunks) }),
      redirect: 'manual',
    })
    let body = await answer.text()
    const type = answer.headers.get('content-type')
    const out: Record<string, string | string[]> = type ? { 'content-type': type } : {}
    const retry = answer.headers.get('retry-after')
    if (retry) out['retry-after'] = retry
    const cache = answer.headers.get('cache-control')
    if (cache) out['cache-control'] = cache
    const cookies = answer.headers.getSetCookie()
    if (cookies.length > 0) out['set-cookie'] = cookies
    if (req.url!.startsWith('/trpc') && answer.status === 401) {
      const trpc = JSON.parse(body)
      body = JSON.stringify({ status: 401, ...trpc.error.data.problem })
      out['content-type'] = 'application/problem+json'
    }
    res.writeHead(answer.status, out).end(body)
  })
}

describe.skipIf(!process.env.DATABASE_URL)('첫 설정 계약', () => {
  let db: ScratchDb | undefined
  afterEach(async () => {
    await db?.drop()
    db = undefined
  })

  it.each([
    ['http', 'http://127.0.0.1:33919', 33919],
    ['https(프록시 뒤)', 'https://erdd.example.com', 33920],
  ])(
    '%s 주소의 새 서버가 @sillplate/auth 의 계약을 지킨다',
    { timeout: 60_000 },
    async (_name, publicUrl, port) => {
      db = await createScratchDb()
      const env = {
        ...TEST_AUTH,
        PUBLIC_URL: publicUrl,
        DATABASE_URL: db.url,
        PORT: String(port),
        HOST: '127.0.0.1',
        LOG_LEVEL: 'fatal',
      }
      const log: string[] = []
      const command = async (args: string[]) => {
        const out: string[] = []
        const io = {
          out: (line: string) => void out.push(line),
          err: (line: string) => void out.push(line),
          askNewPassword: async () => 'contract-command-41',
        }
        if ((await runCli(args, env, io)) !== 0) throw new Error(out.join('\n'))
        return out.join('\n')
      }
      await command(['migrate'])

      const direct = `http://127.0.0.1:${port}`
      const relay = relayTo(direct).listen(0, '127.0.0.1')
      const stop = new AbortController()
      let onListening = () => {}
      const listening = new Promise<void>((resolve) => (onListening = resolve))
      const io = { out: (l: string) => void log.push(l), err: (l: string) => void log.push(l) }
      const served = runCli(['serve'], env, io, { stop: stop.signal, onListening })
      try {
        await Promise.race([listening, served])
        // 마치기 전: 주소의 모양과 상관없이 API 는 닫히고 화면은 열린다.
        for (const path of ['/trpc/auth.me', '/trpc/health.ping', '/TRPC/health.ping', '/ws'])
          expect([path, (await fetch(direct + path)).status]).toEqual([path, 401])
        const before = await (await fetch(`${direct}/trpc/auth.me`)).json()
        expect(before).toMatchObject({
          code: 'unauthenticated',
          error: { data: { code: 'UNAUTHORIZED', problem: { code: 'unauthenticated' } } },
        })

        const names = await checkSetupContract({
          baseUrl: `http://127.0.0.1:${(relay.address() as AddressInfo).port}`,
          publicUrl,
          readLog: () => log.join('\n'),
          run: command,
          protectedPaths: ['/trpc/auth.me', '/trpc/org.list'],
        })
        expect(names.length).toBeGreaterThan(15)
      } finally {
        stop.abort()
        await served
        relay.close()
      }
    },
  )
})
