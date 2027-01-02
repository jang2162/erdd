import { describe, expect, it, vi } from 'vitest'
import {
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_UNAUTHORIZED,
  type Op,
  type PeerSelection,
  type ServerMessage,
} from '@erdd/core'
import { RealtimeHub, type HubConnection, type Verdict } from './realtime.js'

const UID = '018f6b0e-0000-7000-8000-0000000000c1'
const NOTE_OP: Op = {
  action: 'create',
  entity: 'note',
  entityId: UID,
  data: { id: UID, content: '메모', position: { x: 0, y: 0 }, color: '#fff' },
}

/** 수신 프레임과 닫힌 코드를 모으는 가짜 연결. */
function conn(userId: string, name: string, over: Partial<HubConnection> = {}) {
  const received: ServerMessage[] = []
  const closed: number[] = []
  const hub: HubConnection = {
    sessionId: `s-${userId}`,
    userId,
    name,
    send: (text) => received.push(JSON.parse(text) as ServerMessage),
    close: (code) => closed.push(code),
    ...over,
  }
  return { received, closed, hub }
}
const channel = (projectId: string, orgId = 'o1') => ({ orgId, projectId })
const allow = async (_c: unknown, conns: readonly HubConnection[]): Promise<Verdict[]> =>
  conns.map(() => 'ok')
/** 줄에 선 전송이 끝나기를 기다린다. */
const settle = () => new Promise((r) => setTimeout(r, 5))
async function join(hub: RealtimeHub, projectId: string, c: HubConnection) {
  const handle = hub.subscribe(channel(projectId), c)
  await handle.open(async () => 0)
  await settle()
  return {
    setSelections: async (sel: PeerSelection[]) => {
      handle.setSelections(sel)
      await settle()
    },
    close: async () => {
      handle.close()
      await settle()
    },
  }
}
const OPS = { ops: [NOTE_OP], actorUserId: 'u9', actorName: '작성자' }
const opsMessages = (received: ServerMessage[]) => received.filter((m) => m.type === 'ops')
const lastPresence = (received: ServerMessage[]) =>
  [...received].reverse().find((m) => m.type === 'presence')

describe('RealtimeHub', () => {
  it('같은 프로젝트 구독자에게만 op를 전파한다', async () => {
    const hub = new RealtimeHub(allow)
    const a = conn('u1', '갑')
    const b = conn('u2', '을')
    await join(hub, 'p1', a.hub)
    await join(hub, 'p2', b.hub)

    hub.publishOps(channel('p1'), {
      seq: 3,
      ops: [NOTE_OP],
      actorUserId: 'u9',
      actorName: '작성자',
    })
    await settle()

    expect(opsMessages(a.received)).toEqual([
      { type: 'ops', seq: 3, ops: [NOTE_OP], actorUserId: 'u9', actorName: '작성자' },
    ])
    expect(opsMessages(b.received)).toEqual([])
  })

  it('close한 연결은 더 이상 받지 않고 채널이 비면 정리된다', async () => {
    const hub = new RealtimeHub(allow)
    const a = conn('u1', '갑')
    const handle = await join(hub, 'p1', a.hub)
    expect(hub.connectionCount(channel('p1'))).toBe(1)

    await handle.close()
    expect(hub.connectionCount(channel('p1'))).toBe(0)
    hub.publishOps(channel('p1'), {
      seq: 1,
      ops: [NOTE_OP],
      actorUserId: 'u9',
      actorName: '작성자',
    })
    await settle()
    expect(opsMessages(a.received)).toEqual([])
  })

  it('같은 사용자의 소켓 2개는 peers에서 1건으로 합쳐지고 가장 최근 selections를 쓴다', async () => {
    const hub = new RealtimeHub(allow)
    const a1 = conn('u1', '갑')
    const a2 = conn('u1', '갑')
    const h1 = await join(hub, 'p1', a1.hub)
    const h2 = await join(hub, 'p1', a2.hub)

    await h1.setSelections([{ kind: 'table', id: 't1' }])
    await h2.setSelections([{ kind: 'note', id: 'n1' }])

    expect(hub.peers(channel('p1'))).toEqual([
      { userId: 'u1', name: '갑', selections: [{ kind: 'note', id: 'n1' }] },
    ])

    await h1.setSelections([{ kind: 'table', id: 't2' }])
    expect(hub.peers(channel('p1'))).toEqual([
      { userId: 'u1', name: '갑', selections: [{ kind: 'table', id: 't2' }] },
    ])
  })

  it('peers 순서는 참가 순서를 따른다', async () => {
    const hub = new RealtimeHub(allow)
    const a = conn('u1', '갑')
    const b = conn('u2', '을')
    await join(hub, 'p1', a.hub)
    const hb = await join(hub, 'p1', b.hub)
    await hb.setSelections([{ kind: 'table', id: 't1' }]) // 최근 활동은 을이지만 순서는 갑이 먼저
    expect(hub.peers(channel('p1')).map((p) => p.userId)).toEqual(['u1', 'u2'])
  })

  it('구독·선택·해제 때마다 presence를 전파한다', async () => {
    const hub = new RealtimeHub(allow)
    const a = conn('u1', '갑')
    await join(hub, 'p1', a.hub)
    expect(lastPresence(a.received)?.peers).toEqual([{ userId: 'u1', name: '갑', selections: [] }])

    const b = conn('u2', '을')
    const hb = await join(hub, 'p1', b.hub)
    expect(lastPresence(a.received)?.peers.map((p) => p.userId)).toEqual(['u1', 'u2'])

    await hb.setSelections([{ kind: 'table', id: 't1' }])
    expect(lastPresence(a.received)?.peers[1]?.selections).toEqual([{ kind: 'table', id: 't1' }])

    await hb.close()
    expect(lastPresence(a.received)?.peers.map((p) => p.userId)).toEqual(['u1'])
  })

  it('한 소켓의 send가 던져도 나머지 구독자는 전부 받는다', async () => {
    const hub = new RealtimeHub(allow)
    const dead = conn('u0', '끊김', {
      send: () => {
        throw new Error('socket closed')
      },
    }).hub
    const alive = conn('u1', '갑')
    await join(hub, 'p1', dead)
    await join(hub, 'p1', alive.hub)

    expect(() =>
      hub.publishOps(channel('p1'), {
        seq: 1,
        ops: [NOTE_OP],
        actorUserId: 'u9',
        actorName: '작성자',
      }),
    ).not.toThrow()
    await settle()
    expect(opsMessages(alive.received)).toHaveLength(1)
  })

  it('구독자가 없는 프로젝트에 발행해도 던지지 않는다', async () => {
    const hub = new RealtimeHub(allow)
    expect(() =>
      hub.publishOps(channel('none'), {
        seq: 1,
        ops: [NOTE_OP],
        actorUserId: 'u9',
        actorName: '작성자',
      }),
    ).not.toThrow()
    await settle()
    expect(hub.peers(channel('none'))).toEqual([])
  })

  it('여러 건을 고르면 그대로 N건이 전파된다', async () => {
    const hub = new RealtimeHub(allow)
    const a = conn('u1', '갑')
    await join(hub, 'p1', a.hub)
    const b = conn('u2', '을')
    const hb = await join(hub, 'p1', b.hub)

    await hb.setSelections([
      { kind: 'table', id: 't1' },
      { kind: 'table', id: 't2' },
      { kind: 'table', id: 't3' },
    ])

    const peers = lastPresence(a.received)?.peers ?? []
    expect(peers.find((p) => p.userId === b.hub.userId)?.selections).toHaveLength(3)
  })
})

describe('RealtimeHub — 권한의 재확인', () => {
  /** 판정을 시험이 바꾸는 허브. `down` 이면 확인이 실패한다. */
  function setup(opts: ConstructorParameters<typeof RealtimeHub>[1] = {}) {
    const state = { denied: new Map<string, Verdict>(), down: false, calls: 0 }
    const onVerifyError = vi.fn()
    const hub = new RealtimeHub(
      async (_c, conns) => {
        state.calls += 1
        if (state.down) throw new Error('DB down')
        return conns.map((c) => state.denied.get(c.userId) ?? 'ok')
      },
      { retryMs: 20, onVerifyError, ...opts },
    )
    return { hub, state, onVerifyError }
  }

  it('권한을 잃은 사람만 op 를 받지 못한 채 닫히고 나머지는 이어진다', async () => {
    const { hub, state } = setup()
    const out = conn('out', '나간 사람')
    const stay = conn('stay', '남은 사람')
    await join(hub, 'p1', out.hub)
    await join(hub, 'p1', stay.hub)

    state.denied.set('out', WS_CLOSE_FORBIDDEN)
    hub.publishOps(channel('p1'), { seq: 1, ...OPS })
    await settle()

    expect(opsMessages(out.received)).toEqual([])
    expect(out.closed).toEqual([WS_CLOSE_FORBIDDEN])
    expect(opsMessages(stay.received)).toHaveLength(1)
    expect(lastPresence(stay.received)?.peers.map((p) => p.userId)).toEqual(['stay'])
  })

  it('recheckUser 는 그 사람의 연결만 모든 채널에서 바로 닫는다', async () => {
    const { hub, state } = setup()
    const a1 = conn('a', '갑')
    const a2 = conn('a', '갑')
    const b = conn('b', '을')
    await join(hub, 'p1', a1.hub)
    await join(hub, 'p2', a2.hub)
    await join(hub, 'p1', b.hub)
    state.denied.set('a', WS_CLOSE_UNAUTHORIZED)
    await hub.recheckUser('a')
    expect([a1.closed, a2.closed, b.closed]).toEqual([
      [WS_CLOSE_UNAUTHORIZED],
      [WS_CLOSE_UNAUTHORIZED],
      [],
    ])
  })

  it('역할이 바뀌었지만 여전히 볼 수 있으면 ready 로 다시 읽을 때를 알린다', async () => {
    const { hub } = setup()
    const a = conn('a', '갑')
    const b = conn('b', '을')
    await join(hub, 'p1', a.hub)
    await join(hub, 'p1', b.hub)
    hub.publishOps(channel('p1'), { seq: 4, ...OPS })
    await settle()
    a.received.length = 0
    b.received.length = 0
    await hub.recheckUser('a')
    await settle()
    expect(a.closed).toEqual([])
    expect(a.received.filter((m) => m.type === 'ready')).toMatchObject([{ seq: 4 }])
    expect(b.received.filter((m) => m.type === 'ready')).toEqual([])
  })

  it('연결이 붙을 때의 만료 시각을 기억하지 않는다 — 쓰는 동안 늘어난 로그인은 이어지고, 끊긴 세션만 닫힌다', async () => {
    const { hub, state } = setup()
    const a = conn('a', '갑')
    const b = conn('b', '을')
    await join(hub, 'p1', a.hub)
    await join(hub, 'p1', b.hub)
    state.denied.set('b', WS_CLOSE_UNAUTHORIZED)
    await hub.recheckSessions(['s-b'])
    expect(b.closed).toEqual([WS_CLOSE_UNAUTHORIZED])
    hub.publishOps(channel('p1'), { seq: 1, ...OPS })
    await settle()
    expect(a.closed).toEqual([])
    expect(opsMessages(a.received)).toHaveLength(1)
    expect(opsMessages(b.received)).toEqual([])
  })

  it('확인에 실패하면 끊지도 보내지도 않고, 다시 되면 ready 로 놓친 것을 알린다', async () => {
    const { hub, state, onVerifyError } = setup()
    const a = conn('a', '갑')
    await join(hub, 'p1', a.hub)
    a.received.length = 0

    state.down = true
    hub.publishOps(channel('p1'), { seq: 7, ...OPS })
    await settle()
    expect(a.received).toEqual([])
    expect(a.closed).toEqual([])
    expect(onVerifyError).toHaveBeenCalled()

    state.down = false
    await new Promise((r) => setTimeout(r, 60))
    expect(a.received[0]).toMatchObject({ type: 'ready', seq: 7 })
    expect(opsMessages(a.received)).toEqual([])
    hub.publishOps(channel('p1'), { seq: 8, ...OPS })
    await settle()
    expect(opsMessages(a.received)).toMatchObject([{ seq: 8 }])
  })

  it('답하지 않는 확인은 실패로 본다', async () => {
    let hang = false
    const hub = new RealtimeHub(
      (c, conns) => (hang ? new Promise<Verdict[]>(() => {}) : allow(c, conns)),
      { verifyTimeoutMs: 10, retryMs: 10_000 },
    )
    const a = conn('a', '갑')
    await join(hub, 'p1', a.hub)
    hang = true
    hub.publishOps(channel('p1'), { seq: 1, ...OPS })
    await new Promise((r) => setTimeout(r, 30))
    expect(opsMessages(a.received)).toEqual([])
    expect(a.closed).toEqual([])
    hub.stop()
  })

  it('권한이 바뀌기 전에 시작한 확인의 답으로는 참여자 목록을 보내지 않는다', async () => {
    const pending: ((v: Verdict[]) => void)[] = []
    let slow = false
    const hub = new RealtimeHub((c, conns) =>
      slow ? new Promise((r) => pending.push(r)) : allow(c, conns),
    )
    const a = conn('a', '갑')
    const handle = await join(hub, 'p1', a.hub)
    a.received.length = 0
    slow = true
    const sweep = hub.sweep() // 옛 권한으로 시작한 확인
    await new Promise((r) => setTimeout(r, 5))
    const recheck = hub.recheckUser('a')
    pending[0]!(['ok'])
    await sweep
    await handle.setSelections([{ kind: 'table', id: 't1' }])
    expect(a.received).toEqual([])
    for (const answer of pending.slice(1)) answer([WS_CLOSE_FORBIDDEN])
    await recheck
    await settle()
    expect(a.received).toEqual([])
    expect(a.closed).toEqual([WS_CLOSE_FORBIDDEN])
  })

  it('확인을 지나지 못한 연결은 ready 를 받지 못하고 참여자에도 없다', async () => {
    const { hub, state } = setup()
    const b = conn('b', '을')
    await join(hub, 'p1', b.hub)
    state.denied.set('a', WS_CLOSE_FORBIDDEN)
    const a = conn('a', '갑')
    await join(hub, 'p1', a.hub)
    expect(a.received).toEqual([])
    expect(a.closed).toEqual([WS_CLOSE_FORBIDDEN])
    expect(
      b.received.flatMap((m) => (m.type === 'ops' ? [] : m.peers.map((p) => p.userId))),
    ).not.toContain('a')
  })

  it('프로젝트 ID 가 같아도 조직이 다르면 다른 채널이다', async () => {
    const { hub } = setup()
    const a = conn('a', '갑')
    await join(hub, 'p1', a.hub)
    hub.publishOps(channel('p1', 'o2'), { seq: 1, ...OPS })
    await settle()
    expect(opsMessages(a.received)).toEqual([])
  })

  it('한 채널의 연결이 50개여도 보낼 때마다 확인은 한 번이다', async () => {
    const { hub, state } = setup()
    for (let i = 0; i < 50; i += 1) {
      await hub.subscribe(channel('p1'), conn(`u${i}`, '').hub).open(async () => 0)
    }
    await settle()
    state.calls = 0
    hub.publishOps(channel('p1'), { seq: 1, ...OPS })
    await settle()
    expect(state.calls).toBe(1)
  })
})
