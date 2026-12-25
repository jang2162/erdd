import {
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_UNAUTHORIZED,
  type Op,
  type Peer,
  type PeerSelection,
  type ServerMessage,
} from '@erdd/core'

/** 프로젝트 하나의 채널. 조직이 이름에 들어간다 — ID 가 새어도 다른 조직의 채널에 닿지 않는다. */
export type Channel = { orgId: string; projectId: string }
const keyOf = (c: Channel): string => `org:${c.orgId}:project:${c.projectId}`

export type HubConnection = {
  /** `sessions.id`(쿠키의 해시). 로그아웃·만료를 이것으로 다시 본다. */
  sessionId: string
  userId: string
  name: string
  expiresAt: Date
  /** 프레임 1건 전송. 끊긴 소켓이면 던져도 된다 — 허브가 삼킨다. */
  send: (text: string) => void
  /** 소켓을 닫는다. 허브는 부르기 전에 목록에서 빼므로 그 뒤로 보내는 것이 없다. */
  close: (code: number) => void
}

export type Verdict = 'ok' | typeof WS_CLOSE_UNAUTHORIZED | typeof WS_CLOSE_FORBIDDEN

/** 연결마다 지금도 볼 수 있는지 답한다(같은 순서). 알 수 없으면 던진다 — 「볼 수 없다」와 섞지 않는다. */
export type VerifyConnections = (
  channel: Channel,
  conns: readonly HubConnection[],
) => Promise<Verdict[]>

export type HubHandle = {
  /**
   * 구독을 연다. 권한을 확인한 뒤에야 내용을 받기 시작하고 `ready` 를 보낸다. 볼 수 없으면 허브가 닫는다.
   * 확인이나 `loadSeq` 가 실패하면 던진다.
   */
  open: (loadSeq: () => Promise<number>) => Promise<void>
  setSelections: (selections: PeerSelection[]) => void
  close: () => void
}

type Entry = {
  conn: HubConnection
  selections: PeerSelection[]
  /** 참가 순번 — peers 표시 순서(사용자별 최솟값). */
  joinRank: number
  /** 마지막 selection 갱신 순번 — 같은 사용자의 소켓 중 어느 selections를 쓸지 결정. */
  selRank: number
  /** 첫 확인을 지났는가. 아니면 아무것도 받지 않고 peers 에도 없다. */
  active: boolean
  /** 마지막으로 통과한 확인을 **시작한** 시각. 끝난 시각으로 적으면 그사이의 변경을 놓친다. */
  verifiedAt: number
  /** 권한이 바뀌었다고 들을 때마다 는다. 그 전에 시작한 확인은 옛 답이라 버린다. */
  epoch: number
  /** 건너뛴 op 가 있거나 역할이 바뀌었다 — 다시 확인되면 `ready` 를 보내 화면이 다시 읽게 한다. */
  missed: boolean
}

type Room = {
  channel: Channel
  entries: Set<Entry>
  /** 보내는 일을 차례로 돌린다. 확인이 비동기라 줄을 세우지 않으면 op 의 순서가 뒤바뀐다. */
  queue: Promise<void>
  presenceQueued: boolean
  lastSeq: number
  retry: NodeJS.Timeout | undefined
}

const NEVER = Number.NEGATIVE_INFINITY

/**
 * 프로젝트별 실시간 채널. 인메모리 단일 인스턴스 전제다.
 * 소켓도 DB 도 모른다(`send`·`close`·`verify` 만 안다) — 그래서 둘 없이 단위 테스트할 수 있다.
 *
 * **확인되지 않은 연결에는 아무것도 보내지 않는다.**
 * - 모델 변경(op)은 보낼 때마다 다시 확인한다. 참여자 목록은 `presenceFreshMs` 안의 확인이면 된다.
 * - 권한을 바꾼 프로시저는 `recheckUser`·`recheckChannel` 을 부른다. 부르는 순간부터 다시 확인될 때까지 멈춘다.
 * - `sweep` 이 짧은 간격으로 전부를 다시 본다. 세션 만료와 DB 를 직접 고친 것이 여기서 걸린다.
 * - **확인에 실패하면(DB 오류) 끊지 않고 보내지도 않는다.** 잠깐의 장애로 모두를 내보내지 않으면서, 모르는 채 내보내지도
 *   않는다. 다시 확인되면 이어진다.
 */
export class RealtimeHub {
  #rooms = new Map<string, Room>()
  #rank = 0
  #sweeping = false
  #timer: NodeJS.Timeout | undefined
  readonly #verify: VerifyConnections
  readonly #opts: {
    presenceFreshMs: number
    retryMs: number
    verifyTimeoutMs: number
    onVerifyError: (err: unknown) => void
  }

  constructor(
    verify: VerifyConnections,
    opts: Partial<{
      presenceFreshMs: number
      retryMs: number
      verifyTimeoutMs: number
      onVerifyError: (err: unknown) => void
    }> = {},
  ) {
    this.#verify = verify
    this.#opts = {
      presenceFreshMs: 5_000,
      retryMs: 2_000,
      verifyTimeoutMs: 5_000,
      onVerifyError: () => undefined,
      ...opts,
    }
  }

  start(intervalMs: number): void {
    this.#timer = setInterval(() => void this.sweep(), intervalMs)
    this.#timer.unref()
  }

  stop(): void {
    clearInterval(this.#timer)
    for (const room of this.#rooms.values()) clearTimeout(room.retry)
  }

  subscribe(channel: Channel, conn: HubConnection): HubHandle {
    this.#rank += 1
    const entry: Entry = {
      conn,
      selections: [],
      joinRank: this.#rank,
      selRank: this.#rank,
      active: false,
      verifiedAt: NEVER,
      epoch: 0,
      missed: false,
    }
    const key = keyOf(channel)
    let room = this.#rooms.get(key)
    if (!room) {
      room = {
        channel,
        entries: new Set(),
        queue: Promise.resolve(),
        presenceQueued: false,
        lastSeq: 0,
        retry: undefined,
      }
      this.#rooms.set(key, room)
    }
    const joined = room
    joined.entries.add(entry)

    return {
      open: async (loadSeq) => {
        // 목록에 넣은 **뒤에** 확인한다. 먼저 확인하고 넣으면 그사이에 권한을 바꾼 프로시저가 이 연결을 못 본다.
        await this.#check(joined, [entry])
        if (!joined.entries.has(entry)) return
        // seq 를 읽기 전에 켠다. 뒤에 켜면 그사이에 커밋된 op 를 받지도 못하고 ready 의 seq 에도 없다.
        entry.active = true
        const seq = await loadSeq()
        joined.lastSeq = Math.max(joined.lastSeq, seq)
        if (!joined.entries.has(entry)) return
        this.#send(entry, { type: 'ready', seq, peers: this.#peers(joined) })
        this.#queuePresence(joined)
      },
      setSelections: (selections) => {
        if (!joined.entries.has(entry)) return
        this.#rank += 1
        entry.selections = selections
        entry.selRank = this.#rank
        this.#queuePresence(joined)
      },
      close: () => this.#remove(joined, entry),
    }
  }

  publishOps(
    channel: Channel,
    payload: { seq: number; ops: Op[]; actorUserId: string; actorName: string },
  ): void {
    const room = this.#rooms.get(keyOf(channel))
    if (!room) return
    room.lastSeq = Math.max(room.lastSeq, payload.seq)
    this.#enqueue(room, async () => {
      const startedAt = Date.now()
      const active = [...room.entries].filter((e) => e.active)
      const verified = await this.#tryCheck(room, active)
      for (const entry of active) {
        if (!room.entries.has(entry)) continue
        if (verified && entry.verifiedAt >= startedAt)
          this.#send(entry, { type: 'ops', ...payload })
        else entry.missed = true
      }
    })
  }

  /** 이 사람의 연결을 지금 다시 본다. 로그아웃·비밀번호·계정·역할을 바꾼 프로시저가 커밋한 뒤에 부른다. 던지지 않는다. */
  async recheckUser(userId: string): Promise<void> {
    await this.#recheck([...this.#rooms.values()], (e) => e.conn.userId === userId)
  }

  /** 이 채널의 연결을 지금 다시 본다. 프로젝트를 지우거나 멤버를 뺀 뒤에 부른다. 던지지 않는다. */
  async recheckChannel(channel: Channel): Promise<void> {
    const room = this.#rooms.get(keyOf(channel))
    if (room) await this.#recheck([room], () => true)
  }

  /** 모든 연결을 다시 본다. 앞의 것이 아직 돌면 건너뛴다. */
  async sweep(): Promise<void> {
    if (this.#sweeping) return
    this.#sweeping = true
    try {
      for (const room of [...this.#rooms.values()]) {
        await this.#tryCheck(
          room,
          [...room.entries].filter((e) => e.active),
        )
      }
    } finally {
      this.#sweeping = false
    }
  }

  /** 사용자 단위로 합친 참여자 목록. 표시 순서는 참가 순, selections는 가장 최근 갱신본. */
  peers(channel: Channel): Peer[] {
    const room = this.#rooms.get(keyOf(channel))
    return room ? this.#peers(room) : []
  }

  connectionCount(channel: Channel): number {
    return this.#rooms.get(keyOf(channel))?.entries.size ?? 0
  }

  async #recheck(rooms: Room[], match: (e: Entry) => boolean): Promise<void> {
    await Promise.all(
      rooms.map(async (room) => {
        const hit = [...room.entries].filter(match)
        // 확인이 끝나기 전에도 새어 나가지 않게 먼저 무효로 만든다.
        for (const entry of hit) {
          entry.verifiedAt = NEVER
          entry.epoch += 1
          // 볼 수는 있어도 편집 권한이 바뀌었을 수 있다. 다시 확인되면 `ready` 를 받고 화면이 권한을 다시 읽는다.
          entry.missed = true
        }
        if (hit.length > 0) await this.#tryCheck(room, hit)
      }),
    )
  }

  /** `#check` 의 던지지 않는 판. 실패하면 false 이고 곧 다시 본다. */
  async #tryCheck(room: Room, entries: Entry[]): Promise<boolean> {
    try {
      await this.#check(room, entries)
      return true
    } catch (err) {
      this.#opts.onVerifyError(err)
      room.retry ??= setTimeout(() => {
        room.retry = undefined
        void this.#tryCheck(
          room,
          [...room.entries].filter((e) => e.active),
        ).then((ok) => {
          if (ok) this.#queuePresence(room)
        })
      }, this.#opts.retryMs)
      room.retry.unref()
      return false
    }
  }

  /** 연결들을 확인해 통과한 것에 시각을 적고, 볼 수 없는 것은 닫는다. 알 수 없으면 던진다. */
  async #check(room: Room, entries: Entry[]): Promise<void> {
    const startedAt = Date.now()
    const live = entries.filter((entry) => {
      if (!room.entries.has(entry)) return false
      if (entry.conn.expiresAt.getTime() > startedAt) return true
      this.#kick(room, entry, WS_CLOSE_UNAUTHORIZED)
      return false
    })
    if (live.length === 0) return
    const epochs = live.map((e) => e.epoch)
    const verdicts = await withTimeout(
      this.#verify(
        room.channel,
        live.map((e) => e.conn),
      ),
      this.#opts.verifyTimeoutMs,
    )
    live.forEach((entry, i) => {
      if (!room.entries.has(entry)) return
      const verdict = verdicts[i]
      if (verdict !== 'ok') {
        this.#kick(room, entry, verdict ?? WS_CLOSE_FORBIDDEN)
        return
      }
      if (entry.epoch !== epochs[i]) return
      entry.verifiedAt = Math.max(entry.verifiedAt, startedAt)
      if (entry.missed) {
        entry.missed = false
        this.#send(entry, { type: 'ready', seq: room.lastSeq, peers: this.#peers(room) })
      }
    })
  }

  #kick(room: Room, entry: Entry, code: number): void {
    this.#remove(room, entry)
    try {
      entry.conn.close(code)
    } catch {
      /* 이미 끊긴 소켓 */
    }
  }

  #remove(room: Room, entry: Entry): void {
    if (!room.entries.delete(entry)) return
    if (room.entries.size === 0) {
      clearTimeout(room.retry)
      this.#rooms.delete(keyOf(room.channel))
      return
    }
    if (entry.active) this.#queuePresence(room)
  }

  #enqueue(room: Room, job: () => Promise<void>): void {
    room.queue = room.queue.then(job).catch(this.#opts.onVerifyError)
  }

  /** 참여자 목록은 보내는 순간의 것이다. 줄에 이미 있으면 더하지 않는다. */
  #queuePresence(room: Room): void {
    if (room.presenceQueued) return
    room.presenceQueued = true
    this.#enqueue(room, async () => {
      room.presenceQueued = false
      const fresh = (e: Entry) => e.verifiedAt >= Date.now() - this.#opts.presenceFreshMs
      const active = [...room.entries].filter((e) => e.active)
      const stale = active.filter((e) => !fresh(e) || e.conn.expiresAt.getTime() <= Date.now())
      if (stale.length > 0) await this.#tryCheck(room, stale)
      const peers = this.#peers(room)
      for (const entry of active) {
        if (room.entries.has(entry) && fresh(entry)) this.#send(entry, { type: 'presence', peers })
      }
    })
  }

  #peers(room: Room): Peer[] {
    const byUser = new Map<string, { peer: Peer; joinRank: number; selRank: number }>()
    for (const entry of room.entries) {
      if (!entry.active) continue
      const prev = byUser.get(entry.conn.userId)
      if (!prev) {
        byUser.set(entry.conn.userId, {
          peer: { userId: entry.conn.userId, name: entry.conn.name, selections: entry.selections },
          joinRank: entry.joinRank,
          selRank: entry.selRank,
        })
        continue
      }
      if (entry.selRank > prev.selRank) {
        prev.peer.selections = entry.selections
        prev.selRank = entry.selRank
      }
      if (entry.joinRank < prev.joinRank) prev.joinRank = entry.joinRank
    }
    return [...byUser.values()].sort((a, b) => a.joinRank - b.joinRank).map((v) => v.peer)
  }

  #send(entry: Entry, msg: ServerMessage): void {
    // 끊긴 소켓 하나가 나머지 구독자 전파를 막으면 안 된다.
    try {
      entry.conn.send(JSON.stringify(msg))
    } catch {
      /* 무시 — 정리는 소켓 close 핸들러가 한다 */
    }
  }
}

/** DB 가 답하지 않으면 줄이 멈춘 채 쌓인다. 상한을 넘기면 확인 실패로 본다. */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${ms}ms 안에 확인하지 못했습니다`)), ms)
    timer.unref()
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}
