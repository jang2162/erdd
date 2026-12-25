import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import {
  MAX_OPS_PER_MUTATION,
  layoutFromModel,
  modelToFiles,
  type LayoutData,
  type Op,
  type ProjectModel,
} from '@erdd/core'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { writeConfig } from '../config.js'
import { DRAFT_FILE } from '../local/draft.js'
import { LAYOUT_UNDO_FILE } from '../local/layout-undo.js'
import { LAYOUT_FILE } from '../local/store.js'
import { TEST_CONFIG, seedPulled, stubClient } from '../testing/harness.js'
import { CliError } from '../output.js'
import { writeLayoutUndo } from '../local/layout-undo.js'
import { writeTree } from '../tree.js'
import { main } from '../main.js'
import { layout, type LayoutCtx } from './layout.js'

let dir: string
let out: string[]
let err: string[]
const LOCAL_CONFIG = {
  ...TEST_CONFIG,
  serverUrl: null,
  projectId: null,
  dialects: [...TEST_CONFIG.dialects],
  namingRules: { ...TEST_CONFIG.namingRules },
}

/** 샘플(회원관리 그룹: MBR·MBR_GRD) + 미분류 ORD·ORD_ITEM·CD. 관계 MBR→ORD, ORD→ORD_ITEM. */
function richModel(): ProjectModel {
  const m = buildSampleModel()
  const add = (id: string, physicalName: string, x: number) => {
    m.tables[id] = {
      id,
      logicalName: physicalName,
      physicalName,
      comment: null,
      groupId: null,
      position: { x, y: 900 },
      groupPosition: null,
      custom: {},
    }
  }
  add('t3', 'ORD', 0)
  add('t4', 'ORD_ITEM', 0)
  add('t5', 'CD', 0)
  const rel = (id: string, parentTableId: string, childTableId: string) => {
    m.relationships[id] = {
      id,
      parentTableId,
      childTableId,
      columnMappings: [],
      cardinality: '1:N',
      identifying: false,
      name: null,
    }
  }
  rel('r-ord', 't2', 't3')
  rel('r-item', 't3', 't4')
  return m
}

const ctx = (over: Partial<LayoutCtx> = {}): LayoutCtx => ({
  cwd: dir,
  json: false,
  yes: false,
  strict: false,
  dryRun: false,
  revert: false,
  ...over,
})
const readLayoutFile = async (): Promise<LayoutData> =>
  parseYaml(await readFile(join(dir, LAYOUT_FILE), 'utf8')) as LayoutData
const positions = (l: LayoutData) => Object.fromEntries(l.tables.map((t) => [t.name, t.position]))
const lastJson = () => JSON.parse(out.join('').trim().split('\n').at(-1)!)
const exists = async (rel: string) =>
  readFile(join(dir, rel), 'utf8').then(
    () => true,
    () => false,
  )

async function seedLocal(m: ProjectModel) {
  await writeConfig(dir, LOCAL_CONFIG)
  await writeTree(dir, modelToFiles(m).tree)
  await mkdir(join(dir, '.erdd/model'), { recursive: true })
  await writeFile(join(dir, LAYOUT_FILE), stringifyYaml(layoutFromModel(m)), 'utf8')
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'erdd-layout-cmd-'))
  out = []
  err = []
  vi.spyOn(process.stdout, 'write').mockImplementation((c) => {
    out.push(String(c))
    return true
  })
  vi.spyOn(process.stderr, 'write').mockImplementation((c) => {
    err.push(String(c))
    return true
  })
  await seedLocal(richModel())
})
afterEach(() => vi.restoreAllMocks())

describe('erdd layout — file 대상', () => {
  it('--strategy lr 로 layout.yaml 의 position 만 바꾸고 메모·groupPosition 은 그대로 둔다', async () => {
    const before = await readLayoutFile()
    expect(await layout(ctx({ strategy: 'lr' }))).toBe(0)
    const after = await readLayoutFile()
    expect(after.notes).toEqual(before.notes)
    expect(after.notes.length).toBeGreaterThan(0)
    expect(after.tables.map((t) => [t.id, t.groupPosition])).toEqual(
      before.tables.map((t) => [t.id, t.groupPosition]),
    )
    expect(positions(after)).not.toEqual(positions(before))
    // LR: 부모(MBR)가 자식(ORD)보다 왼쪽이다.
    expect(positions(after)['MBR']!.x).toBeLessThan(positions(after)['ORD']!.x)
    expect(out.join('')).toContain(`이동했습니다 — ${LAYOUT_FILE}`)
    // 모델 파일은 건드리지 않는다.
    expect(await readFile(join(dir, '.erdd/model/tables/MBR.yaml'), 'utf8')).toBe(
      stringifyYaml(modelToFiles(richModel()).tree['.erdd/model/tables/MBR.yaml']),
    )
  })

  it('--hints 로 묶음을 주면 그 순서대로 놓고, 끌어온 그룹 멤버를 출력에 알린다', async () => {
    await writeFile(
      join(dir, 'hints.yaml'),
      stringifyYaml({
        flow: 'LR',
        clusters: [
          { name: '코드', tables: ['CD'] },
          { name: '회원', tables: ['MBR'] },
        ],
      }),
    )
    expect(await layout(ctx({ hints: 'hints.yaml' }))).toBe(0)
    const p = positions(await readLayoutFile())
    // 코드 묶음이 먼저(왼쪽), 회원 묶음이 그다음, 나머지(ORD·ORD_ITEM)가 마지막 — 줄이 바뀌면 아래로.
    expect(p['MBR']!.x > p['CD']!.x || p['MBR']!.y > p['CD']!.y).toBe(true)
    expect(p['ORD']!.x > p['MBR']!.x || p['ORD']!.y > p['MBR']!.y).toBe(true)
    expect(p['ORD']!.x > p['CD']!.x || p['ORD']!.y > p['CD']!.y).toBe(true)
    expect(err.join('')).toContain(
      '그룹 회원관리 의 나머지 멤버를 묶음 회원 에 추가했습니다: MBR_GRD',
    )
  })

  it('힌트 오류는 종료 1, --json 봉투에 issues 전부', async () => {
    await writeFile(
      join(dir, 'hints.yaml'),
      stringifyYaml({ clusters: [{ tables: ['NOPE', 'CD'] }, { tables: ['CD'], color: 1 }] }),
    )
    const before = await readFile(join(dir, LAYOUT_FILE), 'utf8')
    expect(await layout(ctx({ hints: 'hints.yaml', json: true }))).toBe(1)
    const env = lastJson()
    expect(env.error.code).toBe('VALIDATION')
    expect(env.error.issues.map((i: { path: string }) => i.path).sort()).toEqual([
      'clusters[0].tables[0]',
      'clusters[1].color',
      'clusters[1].tables[0]',
    ])
    expect(await readFile(join(dir, LAYOUT_FILE), 'utf8')).toBe(before)
  })

  it('--hints 와 --strategy 를 함께 주면 종료 2', async () => {
    expect(await main(['layout', '--hints', 'h.yaml', '--strategy', 'lr'], dir)).toBe(2)
    expect(await main(['layout', '--strategy', 'nope'], dir)).toBe(2)
    expect(await main(['layout', '--revert', '--strategy', 'lr'], dir)).toBe(2)
  })

  it('미저장 편집(draft.json)이 있으면 확정 문구로 거절하고 아무것도 쓰지 않는다', async () => {
    await mkdir(join(dir, '.erdd/local'), { recursive: true })
    await writeFile(join(dir, DRAFT_FILE), '{}')
    const before = await readFile(join(dir, LAYOUT_FILE), 'utf8')
    expect(await layout(ctx({ strategy: 'lr' }))).toBe(1)
    expect(err.join('')).toContain(
      '저장하지 않은 편집이 있습니다. 먼저 erdd serve 화면에서 저장한 뒤 배치를 정리하세요',
    )
    expect(await readFile(join(dir, LAYOUT_FILE), 'utf8')).toBe(before)
    expect(await exists(LAYOUT_UNDO_FILE)).toBe(false)
  })

  it('--dry-run 은 아무것도 쓰지 않고 확정 문구를 낸다, --json 이면 테이블별 새 좌표', async () => {
    const before = await readFile(join(dir, LAYOUT_FILE), 'utf8')
    expect(await layout(ctx({ strategy: 'lr', dryRun: true }))).toBe(0)
    expect(out.join('')).toMatch(
      /^테이블 5개를 이동합니다 \(영역 \d+×\d+\) — 적용하지 않았습니다\n$/,
    )
    out = []
    expect(await layout(ctx({ strategy: 'lr', dryRun: true, json: true }))).toBe(0)
    const env = lastJson()
    expect(env).toMatchObject({ ok: true, dryRun: true, target: 'file', moved: 5 })
    expect(env.tables.map((t: { name: string }) => t.name)).toEqual([
      'CD',
      'MBR',
      'MBR_GRD',
      'ORD',
      'ORD_ITEM',
    ])
    expect(env.tables[0].position).toEqual({ x: expect.any(Number), y: expect.any(Number) })
    expect(await readFile(join(dir, LAYOUT_FILE), 'utf8')).toBe(before)
    expect(await exists(LAYOUT_UNDO_FILE)).toBe(false)
  })

  it('적용하면 layout-undo.json 을 쓰고, --revert 는 그 좌표로 되돌린 뒤 파일을 지운다', async () => {
    const before = positions(await readLayoutFile())
    expect(await layout(ctx({ strategy: 'grid' }))).toBe(0)
    expect(await exists(LAYOUT_UNDO_FILE)).toBe(true)
    out = []
    expect(await layout(ctx({ revert: true }))).toBe(0)
    expect(out.join('')).toBe('테이블 5개를 되돌렸습니다\n')
    expect(positions(await readLayoutFile())).toEqual(before)
    expect(await exists(LAYOUT_UNDO_FILE)).toBe(false)
  })

  it('--revert 는 그 사이 옮겨진 테이블을 건너뛰고 수를 센다', async () => {
    const before = positions(await readLayoutFile())
    expect(await layout(ctx({ strategy: 'grid' }))).toBe(0)
    const l = await readLayoutFile()
    l.tables.find((t) => t.name === 'CD')!.position = { x: 12345, y: 6789 }
    await writeFile(join(dir, LAYOUT_FILE), stringifyYaml(l))
    out = []
    expect(await layout(ctx({ revert: true }))).toBe(0)
    expect(out.join('')).toBe(
      '테이블 4개를 되돌렸습니다 (건너뜀 1개 — 그 사이 이동했거나 삭제되었습니다)\n',
    )
    const p = positions(await readLayoutFile())
    expect(p['CD']).toEqual({ x: 12345, y: 6789 })
    expect(p['MBR']).toEqual(before['MBR'])
  })

  it('되돌릴 것이 없으면 확정 문구, 종료 0', async () => {
    expect(await layout(ctx({ revert: true }))).toBe(0)
    expect(out.join('')).toBe('되돌릴 배치가 없습니다\n')
  })

  it('로컬 전용에서 --target server 는 NO_CONFIG 문구로 실패', async () => {
    expect(await layout(ctx({ target: 'server', json: true }))).toBe(1)
    expect(lastJson().error.code).toBe('NO_CONFIG')
    expect(lastJson().error.message).toContain('연결 설정이 없습니다')
  })

  it('두 번 돌려도 layout.yaml 이 바이트 단위로 같다', async () => {
    expect(await layout(ctx({ strategy: 'groups' }))).toBe(0)
    const first = await readFile(join(dir, LAYOUT_FILE), 'utf8')
    out = []
    expect(await layout(ctx({ strategy: 'groups' }))).toBe(0)
    expect(out.join('')).toBe('이동할 테이블이 없습니다\n')
    expect(await readFile(join(dir, LAYOUT_FILE), 'utf8')).toBe(first)
  })
})

/** `.erdd/` 아래 파일 전부(경로 → 내용). layout-undo.json 은 뺀다 — 서버 대상도 그것은 쓴다. */
async function snapshotFiles(): Promise<Record<string, string>> {
  const outMap: Record<string, string> = {}
  const walk = async (rel: string) => {
    for (const e of await readdir(join(dir, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`
      if (e.isDirectory()) await walk(r)
      else if (r !== LAYOUT_UNDO_FILE) outMap[r] = await readFile(join(dir, r), 'utf8')
    }
  }
  await walk('.erdd')
  return outMap
}

type PushInput = { projectId: string; expectedSeq: number; ops: Op[]; summary: string }

describe('erdd layout — server 대상', () => {
  let server: ProjectModel
  beforeEach(async () => {
    server = richModel()
    await writeConfig(dir, { ...TEST_CONFIG, dialects: [...TEST_CONFIG.dialects] })
    await seedPulled(dir, server)
  })

  /** push 를 받으면 서버 모델에 좌표를 얹고 seq 를 올리는 스텁. */
  function liveServer(start = 117) {
    let seq = start
    const stub = stubClient(server, {
      getImpl: () => ({ model: structuredClone(server), seq }),
      pushImpl: async (input) => {
        for (const op of (input as PushInput).ops) {
          if (op.action !== 'update' || op.entity !== 'table') continue
          server.tables[op.entityId]!.position = op.changes['position']!.to as {
            x: number
            y: number
          }
        }
        return { seq: ++seq }
      },
    })
    return stub
  }

  it('서버 연결 프로젝트의 기본 대상은 server 다 — model.get 뒤 model.push 를 expectedSeq·summary 「자동 정렬 (CLI)」로 한 번 부르고, op 은 전부 entity table·changes 는 position 하나뿐이다', async () => {
    const { client, pushCalls } = liveServer()
    expect(await layout(ctx({ client, yes: true, strategy: 'lr' }))).toBe(0)
    expect(pushCalls).toHaveLength(1)
    const input = pushCalls[0] as PushInput
    expect(input).toMatchObject({
      projectId: TEST_CONFIG.projectId,
      expectedSeq: 117,
      summary: '자동 정렬 (CLI)',
    })
    expect(input.ops.length).toBe(5)
    for (const op of input.ops) {
      expect(op).toMatchObject({ action: 'update', entity: 'table' })
      expect(Object.keys((op as Extract<Op, { action: 'update' }>).changes)).toEqual(['position'])
    }
    expect(out.join('')).toBe('테이블 5개를 이동했습니다 — 서버 (seq 118)\n')
  })

  it('로컬 파일·base.json·layout.yaml 을 건드리지 않는다', async () => {
    const before = await snapshotFiles()
    const { client } = liveServer()
    expect(await layout(ctx({ client, yes: true, strategy: 'grid' }))).toBe(0)
    expect(await snapshotFiles()).toEqual(before)
  })

  it('--yes 없이 confirm 이 없으면 확정 문구로 멈추고 push 를 부르지 않는다, confirm 이 false 면 CANCELLED', async () => {
    const { client, pushCalls } = liveServer()
    expect(await layout(ctx({ client, json: true, strategy: 'lr' }))).toBe(1)
    expect(lastJson().error).toMatchObject({
      code: 'CANCELLED',
      message: '확인이 필요한 변경입니다 — 비대화형(--json)에서는 --yes를 함께 주세요',
    })
    expect(err.join('')).toContain('테이블 5개의 서버 좌표를 변경합니다.')
    const questions: string[] = []
    const confirm = async (q: string) => {
      questions.push(q)
      return false
    }
    expect(await layout(ctx({ client, confirm, strategy: 'lr' }))).toBe(1)
    expect(questions).toEqual(['계속할까요?'])
    expect(err.join('')).toContain('사용자가 취소했습니다')
    expect(pushCalls).toHaveLength(0)
  })

  it('CONFLICT 면 다시 받아 다시 계산해 한 번 더 보내고, 두 번째도 CONFLICT 면 실패한다', async () => {
    let gets = 0
    let pushes = 0
    const { client, pushCalls } = stubClient(server, {
      getImpl: () => {
        gets++
        return { model: structuredClone(server), seq: 117 + gets }
      },
      pushImpl: async () => {
        pushes++
        if (pushes === 1) throw new CliError('CONFLICT', '동시 수정이 감지됐습니다')
        return { seq: 200 }
      },
    })
    expect(await layout(ctx({ client, yes: true, strategy: 'lr' }))).toBe(0)
    expect(gets).toBe(2)
    expect(pushCalls.map((c) => (c as PushInput).expectedSeq)).toEqual([118, 119])
    expect(out.join('')).toContain('(seq 200)')

    // 세 번째 호출은 상한을 넘은 것이다 — 가드가 사라지면 무한 루프 대신 이 오류로 실패한다.
    let calls = 0
    const always = stubClient(server, {
      pushImpl: async () => {
        calls++
        if (calls > 2)
          throw new Error(`model.push 를 ${calls}번째 불렀다 — 재시도 상한(2회)을 넘었다`)
        throw new CliError('CONFLICT', '동시 수정이 감지됐습니다')
      },
    })
    expect(
      await layout(ctx({ client: always.client, yes: true, strategy: 'lr', json: true })),
    ).toBe(1)
    expect(always.pushCalls).toHaveLength(2)
    expect(lastJson().error.code).toBe('CONFLICT')
  })

  it('push 가 CONFLICT 가 아닌 오류를 내면 다시 보내지 않고 그 오류 코드로 끝난다', async () => {
    const { client, pushCalls } = stubClient(server, {
      pushImpl: async () => {
        throw new CliError('NETWORK', '연결이 끊겼습니다')
      },
    })
    expect(await layout(ctx({ client, yes: true, strategy: 'lr', json: true }))).toBe(1)
    expect(pushCalls).toHaveLength(1)
    expect(lastJson().error.code).toBe('NETWORK')
    expect(await exists(LAYOUT_UNDO_FILE)).toBe(false)
  })

  it('op 이 5000 을 넘으면 push 를 부르지 않고 실패한다', async () => {
    for (let i = 0; i <= MAX_OPS_PER_MUTATION; i++) {
      const id = `x${String(i).padStart(5, '0')}`
      server.tables[id] = { ...server.tables['t5']!, id, physicalName: `X${i}` }
    }
    const { client, pushCalls } = liveServer()
    expect(await layout(ctx({ client, yes: true, strategy: 'grid', json: true }))).toBe(1)
    expect(lastJson().error.code).toBe('VALIDATION')
    expect(lastJson().error.message).toContain(String(MAX_OPS_PER_MUTATION))
    expect(pushCalls).toHaveLength(0)
  })

  it('--revert(server) 는 서버의 지금 좌표가 after 와 같은 테이블만 되돌리고, 다른 projectId 의 기록이면 VALIDATION', async () => {
    const original = structuredClone(server)
    const { client, pushCalls } = liveServer()
    expect(await layout(ctx({ client, yes: true, strategy: 'grid' }))).toBe(0)
    // 그 사이 다른 사용자가 웹에서 CD 를 옮겼다.
    server.tables['t5']!.position = { x: 4242, y: 4242 }
    out = []
    expect(await layout(ctx({ client, yes: true, revert: true }))).toBe(0)
    expect(out.join('')).toBe(
      '테이블 4개를 되돌렸습니다 (건너뜀 1개 — 그 사이 이동했거나 삭제되었습니다)\n',
    )
    const revertPush = pushCalls[1] as PushInput
    expect(revertPush.ops.map((o) => o.entityId).sort()).toEqual(['t1', 't2', 't3', 't4'])
    for (const id of ['t1', 't2', 't3', 't4'])
      expect(server.tables[id]!.position).toEqual(original.tables[id]!.position)
    expect(server.tables['t5']!.position).toEqual({ x: 4242, y: 4242 })
    expect(await exists(LAYOUT_UNDO_FILE)).toBe(false)

    await writeLayoutUndo(dir, {
      formatVersion: 1,
      target: 'server',
      projectId: 'other-project',
      createdAt: '2026-11-09T00:00:00.000Z',
      tables: { t1: { before: { x: 0, y: 0 }, after: { x: 1, y: 1 } } },
    })
    expect(await layout(ctx({ client, yes: true, revert: true, json: true }))).toBe(1)
    expect(lastJson().error.code).toBe('VALIDATION')
    expect(pushCalls).toHaveLength(2)
  })

  it('--revert(server) 도 확인을 받는다', async () => {
    const { client, pushCalls } = liveServer()
    expect(await layout(ctx({ client, yes: true, strategy: 'grid' }))).toBe(0)
    expect(await layout(ctx({ client, revert: true, json: true }))).toBe(1)
    expect(lastJson().error.code).toBe('CANCELLED')
    expect(pushCalls).toHaveLength(1)
    expect(await exists(LAYOUT_UNDO_FILE)).toBe(true)
  })

  it('--revert 의 --target 이 기록된 대상과 다르면 USAGE 로 거절하고 아무것도 되돌리지 않는다', async () => {
    const { client, pushCalls } = liveServer()
    expect(await layout(ctx({ client, yes: true, strategy: 'grid' }))).toBe(0)
    const before = await readFile(join(dir, LAYOUT_UNDO_FILE), 'utf8')
    expect(await layout(ctx({ client, yes: true, revert: true, target: 'file', json: true }))).toBe(
      2,
    )
    expect(lastJson().error.code).toBe('USAGE')
    expect(lastJson().error.message).toContain('--target server')
    expect(pushCalls).toHaveLength(1)
    expect(await readFile(join(dir, LAYOUT_UNDO_FILE), 'utf8')).toBe(before)
  })

  it('--target file 은 서버를 부르지 않고 layout.yaml 에 쓴다', async () => {
    const calls: string[] = []
    const client = {
      query: async (p: string) => {
        calls.push(p)
        throw new Error('서버를 부르면 안 된다')
      },
      mutate: async (p: string) => {
        calls.push(p)
        throw new Error('서버를 부르면 안 된다')
      },
    } as unknown as LayoutCtx['client']
    expect(await layout(ctx({ client, target: 'file', strategy: 'lr' }))).toBe(0)
    expect(calls).toEqual([])
    expect(out.join('')).toContain(`이동했습니다 — ${LAYOUT_FILE}`)
    expect((await readLayoutFile()).tables).toHaveLength(5)
  })
})
