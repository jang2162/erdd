import type { FastifyRequest } from 'fastify'

type Headers = Readonly<Record<string, string | string[] | undefined>>

/**
 * 브라우저가 보낸 요청이 이 서버의 화면에서 왔는가. 쿠키는 브라우저가 스스로 싣는다 — 「누구의 브라우저인가」는 말해도
 * 「어느 화면이 보냈는가」는 말하지 않는다. `SameSite=Lax` 는 다른 사이트만 막고, **같은 상위 도메인의 다른 서브도메인은
 * 같은 사이트로 본다.** WebSocket 에는 CORS 도 없다. 그래서 브라우저가 싣는 두 헤더로 가른다(페이지의 코드는 못 바꾼다).
 *
 * - `Sec-Fetch-Site`: 브라우저가 이미 비교한 결과다. `same-origin` 과 `none`(사람이 직접 연 것)만 이 화면이다. 프록시가
 *   `Host` 를 어떻게 바꿔도 흔들리지 않는다. HTTPS 와 localhost 에서만 오고, Chromium 은 WebSocket 에 싣지 않는다.
 * - `Origin`: 위 헤더가 없을 때 `PUBLIC_URL`·`Host`·`X-Forwarded-Host` 의 **호스트 이름**과 비교한다. 포트와 프로토콜은 보지 않는다 —
 *   TLS 를 끝내는 프록시 뒤에서는 둘 다 달라진다. 쿠키도 포트를 가리지 않는다.
 *
 * 둘 다 없으면 브라우저의 화면이 낸 것이 아니다(CLI·curl) — 막지 않는다.
 *
 * `X-Forwarded-Host` 를 믿을 프록시인지 가리지 않고 읽는 것은 의도다. 여기서 거르는 것은 남의 화면이 시킨 브라우저이고, 화면은
 * CORS 사전 요청 없이 이 헤더를 싣지 못한다. 요청을 직접 지어 보내는 쪽은 `Origin` 도 뺄 수 있다.
 */
export function fromAnotherOrigin(headers: Headers, publicUrl: string): boolean {
  const site = headers['sec-fetch-site']
  if (site !== undefined) return site !== 'same-origin' && site !== 'none'
  const origin = headers['origin']
  if (origin === undefined) return false
  const from = hostnameOf(String(origin))
  if (from === null) return true
  if (hostnameOf(publicUrl) === from) return false
  const here = [headers['host'], ...String(headers['x-forwarded-host'] ?? '').split(',')]
  return !here.some((h) => h !== undefined && hostnameOf(`http://${String(h).trim()}`) === from)
}

/** 소문자·퓨니코드로 맞춘 호스트 이름. 읽지 못하면(`Origin: null` 등) null. */
function hostnameOf(url: string): string | null {
  return URL.canParse(url) ? new URL(url).hostname : null
}

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/** 상태를 바꾸거나 연결을 여는 요청인가. WebSocket 업그레이드는 GET 으로 온다. */
export function changesState(method: string, headers: Headers): boolean {
  return !SAFE_METHODS.has(method) || String(headers['upgrade'] ?? '').toLowerCase() === 'websocket'
}

/**
 * 거절할 요청인가. 거절하면 로그에 남긴다 — 프록시가 헤더를 바꿔 제 화면이 막히면 운영자가 이 줄로 안다.
 * 자격이 쿠키가 아닌 요청도 함께 막는다(로그인·초대 수락을 남의 화면이 시키는 것).
 */
export function rejectsForeignRequest(req: FastifyRequest, publicUrl: string): boolean {
  const { headers } = req
  if (!changesState(req.method, headers) || !fromAnotherOrigin(headers, publicUrl)) return false
  req.log.warn(
    {
      origin: headers['origin'],
      host: headers['host'],
      forwardedHost: headers['x-forwarded-host'],
      fetchSite: headers['sec-fetch-site'],
      path: req.routeOptions.url,
    },
    '다른 주소의 화면에서 온 요청을 거절했습니다',
  )
  return true
}
