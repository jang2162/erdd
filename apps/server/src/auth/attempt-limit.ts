import { BlockList, isIP, isIPv4, isIPv6 } from 'node:net'

/**
 * 초대 링크를 두드리는 것을 제한한다. 기록은 프로세스 메모리에 있다 — 서버는 한 프로세스이고, 다시 띄우면 비워진다.
 * 비밀번호와 복구 링크의 제한은 `@sillplate/auth` 가 갖는다.
 *
 * **사설 주소는 막지 않는다.** 프록시가 `X-Forwarded-For` 를 보내지 않으면 모든 사람이 프록시의 사설 주소 하나로 보인다.
 * 그때 주소로 막으면 한 사람이 서버 전체의 초대를 막는다.
 */
export const LINK_LIMIT = { windowMs: 15 * 60 * 1000, perAddress: 30, maxKeys: 10_000 }

/** 키마다 창 안의 시도 시각. */
class AttemptLog {
  readonly #entries = new Map<string, number[]>()
  constructor(
    readonly limit: number,
    readonly windowMs: number,
    readonly maxKeys: number,
  ) {}

  #live(key: string, now: number): number[] {
    const stamps = (this.#entries.get(key) ?? []).filter((t) => t > now - this.windowMs)
    if (stamps.length === 0) this.#entries.delete(key)
    else this.#entries.set(key, stamps)
    return stamps
  }

  /** 막혀 있으면 풀리기까지 남은 ms, 아니면 0. */
  blockedFor(key: string, now: number): number {
    const stamps = this.#live(key, now)
    if (stamps.length < this.limit) return 0
    return stamps[stamps.length - this.limit]! + this.windowMs - now
  }

  add(key: string, now: number): void {
    const stamps = this.#live(key, now)
    if (stamps.length === 0 && this.#entries.size >= this.maxKeys) this.#evict(now)
    this.#entries.set(key, [...stamps, now])
  }

  /** 기록이 가장 적은 키를 버린다. 넣은 순서로 버리면 새 키를 쏟아부어 막힌 기록을 씻을 수 있다. */
  #evict(now: number): void {
    let pick: { key: string; count: number; last: number } | undefined
    for (const key of [...this.#entries.keys()]) {
      const stamps = this.#live(key, now)
      if (stamps.length === 0) return
      const last = stamps.at(-1)!
      if (!pick || stamps.length < pick.count || (stamps.length === pick.count && last < pick.last))
        pick = { key, count: stamps.length, last }
    }
    if (pick) this.#entries.delete(pick.key)
  }
}

/** 토큰이 256비트라 맞힐 수는 없고, 세션 없이 닿는 곳을 끝없이 두드리는 것만 막는다. 죽은 링크를 낸 횟수를 주소로 센다. */
export class LinkLimiter {
  readonly #addresses: AttemptLog
  readonly #now: () => number
  constructor(rule: typeof LINK_LIMIT = LINK_LIMIT, now: () => number = Date.now) {
    this.#addresses = new AttemptLog(rule.perAddress, rule.windowMs, rule.maxKeys)
    this.#now = now
  }
  blockedFor(ip: string): number {
    return isPrivateAddress(ip) ? 0 : this.#addresses.blockedFor(addressKey(ip), this.#now())
  }
  failed(ip: string): void {
    if (!isPrivateAddress(ip)) this.#addresses.add(addressKey(ip), this.#now())
  }
}

const PRIVATE = new BlockList()
for (const [net, prefix] of [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['169.254.0.0', 16],
  ['100.64.0.0', 10],
] as const)
  PRIVATE.addSubnet(net, prefix, 'ipv4')
PRIVATE.addAddress('::1', 'ipv6')
PRIVATE.addSubnet('fc00::', 7, 'ipv6')
PRIVATE.addSubnet('fe80::', 10, 'ipv6')

/** IPv4 를 담은 IPv6(`::ffff:1.2.3.4`)은 그 IPv4 로 읽는다. 듀얼스택 소켓이 IPv4 연결을 이 모양으로 준다. */
const unmapped = (ip: string): string => {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]
  return v4 !== undefined && isIPv4(v4) ? v4 : ip
}

/** 프록시일 수 있는 주소인가. IP 로 읽히지 않는 값도 그렇게 본다 — 믿고 막을 근거가 없다. */
export function isPrivateAddress(raw: string): boolean {
  const ip = unmapped(raw)
  const family = isIP(ip)
  return family === 0 || PRIVATE.check(ip, family === 4 ? 'ipv4' : 'ipv6')
}

/** 세는 단위. IPv6 는 한 회선이 /64 를 통째로 받으므로 앞 64비트로 묶는다. */
export function addressKey(raw: string): string {
  const ip = unmapped(raw)
  if (!isIPv6(ip)) return ip
  const [head = '', tail] = ip.split('%')[0]!.toLowerCase().split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail === undefined || tail === '' ? [] : tail.split(':')
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right]
  return `${groups
    .slice(0, 4)
    .map((g) => Number.parseInt(g, 16).toString(16))
    .join(':')}::/64`
}
