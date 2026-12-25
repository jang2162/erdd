import { createHash } from 'node:crypto'
import { BlockList, isIP, isIPv4, isIPv6 } from 'node:net'

/**
 * 비밀번호와 일회용 링크를 맞혀 보는 것을 제한한다. 기록은 프로세스 메모리에 있다 — 서버는 한 프로세스이고, 다시 띄우면 비워진다.
 *
 * **남이 내 계정을 잠그지 못한다.** 계정만으로 막는 규칙이 없다. 막는 것은 둘이다.
 * - **이메일 + 주소**: 그 주소에서 그 계정으로 틀린 횟수. 다른 주소에 있는 주인은 그대로 로그인한다.
 * - **주소**: 한 주소가 계정을 바꿔 가며 틀린 횟수. **그 주소에서 로그인한 적이 있는 계정은 걸리지 않는다** — 한 주소를 나눠 쓰는
 *   사무실에서 한 사람이 나머지를 막지 못하게 한다. 이 계정들도 위 규칙은 받는다.
 *
 * **사설 주소는 주소만으로 막지 않는다.** 프록시가 `X-Forwarded-For` 를 보내지 않으면 모든 사람이 프록시의 사설 주소 하나로 보인다.
 * 그때 주소로 막으면 한 사람이 서버 전체의 로그인을 막는다.
 *
 * 대가: 주소를 많이 가진 쪽은 주소마다 한도만큼 맞혀 볼 수 있다. 계정 하나로 묶어 막으면 그 한도로 주인을 잠글 수 있어 택하지 않았다.
 */
export type LimitRule = { windowMs: number; perPair: number; perAddress: number; maxKeys: number }

export const LOGIN_LIMIT: LimitRule = {
  windowMs: 15 * 60 * 1000,
  perPair: 10,
  perAddress: 50,
  maxKeys: 10_000,
}
export const LINK_LIMIT = { windowMs: 15 * 60 * 1000, perAddress: 30, maxKeys: 10_000 }
/** 이 안에 로그인한 적이 있는 (계정, 주소)는 주소 제한에서 뺀다. */
const KNOWN_MS = 30 * 24 * 60 * 60 * 1000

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

  removeOne(key: string, stamp: number): void {
    const stamps = this.#entries.get(key)
    const at = stamps?.indexOf(stamp) ?? -1
    if (stamps === undefined || at < 0) return
    stamps.splice(at, 1)
    if (stamps.length === 0) this.#entries.delete(key)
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

export type Admission =
  | { ok: false; retryAfterMs: number; scope: 'pair' | 'address' }
  | {
      ok: true
      /** 비밀번호가 맞았다 — 이 시도의 자리만 뺀다. 앞선 실패까지 지우면 자기 계정으로 사이사이 로그인해 기록을 씻는다. */
      succeeded: () => void
      /** 비밀번호를 비교하지 못하고 끝났다(DB 오류) — 맞혀 본 것이 아니다. */
      abandoned: () => void
    }

export class LoginLimiter {
  readonly #pairs: AttemptLog
  readonly #addresses: AttemptLog
  readonly #known = new Map<string, number>()
  readonly #rule: LimitRule
  readonly #now: () => number

  constructor(rule: LimitRule = LOGIN_LIMIT, now: () => number = Date.now) {
    this.#rule = rule
    this.#now = now
    this.#pairs = new AttemptLog(rule.perPair, rule.windowMs, rule.maxKeys)
    this.#addresses = new AttemptLog(rule.perAddress, rule.windowMs, rule.maxKeys)
  }

  /**
   * 비밀번호를 비교하기 **전에** 부른다. 받아 주면 자리를 먼저 잡는다 — 틀리면 그대로 실패로 남는다. 나중에 세면 동시에 보낸
   * 요청이 모두 통과한다. 계정이 있는지는 보지 않으므로 없는 이메일도 똑같이 막힌다.
   */
  begin(email: string, ip: string): Admission {
    const now = this.#now()
    const address = addressKey(ip)
    // 이메일은 길이 제한이 없어 해시로 줄인다.
    const pair = createHash('sha256').update(`${address}\n${email}`).digest('base64url')
    const pairWait = this.#pairs.blockedFor(pair, now)
    if (pairWait > 0) return { ok: false, retryAfterMs: pairWait, scope: 'pair' }

    const countsAddress = !isPrivateAddress(ip)
    if (countsAddress && (this.#known.get(pair) ?? -KNOWN_MS) <= now - KNOWN_MS) {
      const wait = this.#addresses.blockedFor(address, now)
      if (wait > 0) return { ok: false, retryAfterMs: wait, scope: 'address' }
    }
    this.#pairs.add(pair, now)
    if (countsAddress) this.#addresses.add(address, now)
    const release = () => {
      this.#pairs.removeOne(pair, now)
      if (countsAddress) this.#addresses.removeOne(address, now)
    }
    return {
      ok: true,
      succeeded: () => {
        release()
        this.#known.delete(pair)
        if (this.#known.size >= this.#rule.maxKeys) {
          this.#known.delete(this.#known.keys().next().value!)
        }
        this.#known.set(pair, now)
      },
      abandoned: release,
    }
  }
}

/**
 * 초대·재설정 링크. 토큰이 256비트라 맞힐 수는 없고, 세션 없이 닿는 곳을 끝없이 두드리는 것만 막는다. 죽은 링크를 낸 횟수를
 * 주소로 센다. 사설 주소는 위와 같은 이유로 세지 않는다.
 */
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
