import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import {
  MAX_OPS_PER_MUTATION,
  applyLayout,
  computeLayout,
  diffModels,
  estimateTableSizes,
  filesToModel,
  layoutFromModel,
  resolveLayoutHints,
  strategyRequest,
  type LayoutRequest,
  type LayoutStrategy,
  type Position,
  type ProjectModel,
  type ResolvedHints,
} from '@erdd/core'
import { readConfig, requireConnection, type Connection, type ErddConfig } from '../config.js'
import { hasDraft } from '../local/draft.js'
import {
  readLayoutUndo,
  removeLayoutUndo,
  revertPlan,
  writeLayoutUndo,
  type LayoutUndo,
} from '../local/layout-undo.js'
import { LAYOUT_FILE, LayoutParseError, readLayout } from '../local/store.js'
import { dagreLayered } from '../layout-dagre.js'
import { CliError, emit, note } from '../output.js'
import { readTree } from '../tree.js'
import { clientFor, run, type CommandCtx } from './context.js'

export type LayoutTarget = 'server' | 'file'
export const LAYOUT_TARGETS: readonly LayoutTarget[] = ['server', 'file']

export type LayoutCtx = CommandCtx & {
  hints?: string
  strategy?: LayoutStrategy
  target?: LayoutTarget
  dryRun: boolean
  revert: boolean
}

/** `erdd serve` 화면의 미저장 편집을 덮지 않는다 — `changes new` 와 같은 갈래다. */
export const LAYOUT_UNSAVED_REFUSAL =
  '저장하지 않은 편집이 있습니다. 먼저 erdd serve 화면에서 저장한 뒤 배치를 정리하세요'

/** 한 번의 계산 결과. `after` 는 반올림한 새 좌표다. */
type Plan = {
  next: Map<string, Position>
  /** 좌표가 실제로 바뀐 테이블만. */
  moved: Map<string, { before: Position; after: Position }>
  area: { width: number; height: number }
  pulled: ResolvedHints['pulled']
}

const samePos = (a: Position, b: Position) => a.x === b.x && a.y === b.y

/**
 * 좌표를 계산한다. 크기는 글자 수 추정(`estimateTableSizes`, 물리+논리)이다 — CLI 에는 실측이 없다.
 *
 * 좌표는 정수로 반올림한다. `--revert` 는 「지금 좌표 = 이번에 넣은 좌표」 를 정확히 비교하므로
 * 저장소(YAML·서버 jsonb)를 오가며 흔들릴 소수를 남기지 않는다. 겹침 여유(간격 60 이상)에 비해
 * 반올림 오차(0.5)는 작다.
 */
function plan(model: ProjectModel, hints: ResolvedHints | null, strategy: LayoutStrategy): Plan {
  const ids = Object.keys(model.tables)
  const sizes = estimateTableSizes(model, ids, 'both')
  let req: LayoutRequest
  if (hints === null) req = strategyRequest(model, strategy, ids, sizes)
  else {
    const base = strategyRequest(model, 'tb', ids, sizes)
    req = { ...base, clusters: hints.clusters, direction: hints.direction, flow: hints.flow }
  }
  const raw = computeLayout(req, dagreLayered)
  const next = new Map<string, Position>()
  const moved: Plan['moved'] = new Map()
  let width = 0
  let height = 0
  for (const [id, p] of raw) {
    const after = { x: Math.round(p.x), y: Math.round(p.y) }
    next.set(id, after)
    const before = model.tables[id]!.position
    if (!samePos(before, after)) moved.set(id, { before: { ...before }, after })
    const s = sizes.get(id)!
    width = Math.max(width, after.x + s.width)
    height = Math.max(height, after.y + s.height)
  }
  return { next, moved, area: { width, height }, pulled: hints?.pulled ?? [] }
}

function withPositions(
  model: ProjectModel,
  positions: ReadonlyMap<string, Position>,
): ProjectModel {
  const tables = { ...model.tables }
  for (const [id, p] of positions) {
    const t = tables[id]
    if (t !== undefined) tables[id] = { ...t, position: { ...p } }
  }
  return { ...model, tables }
}

/** 힌트 파일을 YAML 로 읽는다(해석 전). */
function readHintsRaw(ctx: LayoutCtx): unknown {
  const abs = isAbsolute(ctx.hints!) ? ctx.hints! : join(ctx.cwd, ctx.hints!)
  try {
    return parseYaml(readFileSync(abs, 'utf8'))
  } catch (err) {
    throw new CliError('VALIDATION', `힌트 파일을 읽지 못했습니다: ${(err as Error).message}`)
  }
}

/** 해석한다. 오류는 전부 모아 VALIDATION 으로 던지고, `announce` 면 끌어온 그룹 멤버를 알린다. */
function resolveHints(raw: unknown, model: ProjectModel, announce: boolean): ResolvedHints {
  const r = resolveLayoutHints(raw, model)
  if (!r.ok) {
    throw new CliError(
      'VALIDATION',
      [`힌트 오류 ${r.issues.length}건`, ...r.issues.map((i) => `  ${i.path}: ${i.message}`)].join(
        '\n',
      ),
      { issues: r.issues },
    )
  }
  if (announce) {
    for (const p of r.hints.pulled) {
      note(
        `그룹 ${p.groupName} 의 나머지 멤버를 묶음 ${p.clusterLabel} 에 추가했습니다: ${p.tables.join(', ')}`,
      )
    }
  }
  return r.hints
}

function namesOf(model: ProjectModel, positions: ReadonlyMap<string, Position>) {
  return [...positions]
    .map(([id, position]) => ({ id, name: model.tables[id]?.physicalName ?? id, position }))
    .sort((a, b) => (a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1))
}

function revertMessage(restored: number, skipped: number): string {
  return (
    `테이블 ${restored}개를 되돌렸습니다` +
    (skipped > 0 ? ` (건너뜀 ${skipped}개 — 그 사이 이동했거나 삭제되었습니다)` : '')
  )
}

/** 대상 결정. 로컬 전용에서 `server` 를 고르면 `requireConnection` 이 NO_CONFIG 로 막는다. */
function resolveTarget(config: ErddConfig, asked: LayoutTarget | undefined): LayoutTarget {
  const connected = config.serverUrl !== null && config.projectId !== null
  if (asked === 'server') requireConnection(config)
  return asked ?? (connected ? 'server' : 'file')
}

// ── file 대상 ───────────────────────────────────────────────────────────────

/** 디스크 파일 + `layout.yaml` 로 모델을 만든다. 미저장 편집이 있으면 거절한다. */
async function loadFileModel(cwd: string): Promise<ProjectModel> {
  if (await hasDraft(cwd))
    throw new CliError('VALIDATION', LAYOUT_UNSAVED_REFUSAL, { reason: 'unsaved' })
  const files = filesToModel(await readTree(cwd))
  if (!files.ok) {
    throw new CliError(
      'VALIDATION',
      [
        `파싱 오류 ${files.issues.length}건`,
        ...files.issues.map((i) => `  ${i.path}: ${i.message}`),
      ].join('\n'),
      { parseErrors: files.issues },
    )
  }
  try {
    return applyLayout(files.model, await readLayout(cwd))
  } catch (err) {
    if (err instanceof LayoutParseError)
      throw new CliError('VALIDATION', `${LAYOUT_FILE} 을 읽지 못했습니다: ${err.message}`)
    throw err
  }
}

/**
 * 좌표만 바꿔 `layout.yaml` 을 다시 쓴다. 메모·`groupPosition` 은 읽은 그대로 돌아간다 — 모델이
 * `applyLayout` 으로 그것들을 이미 품고 있다. 쓰는 모양은 serve 의 저장과 같다
 * (`stringifyYaml(layoutFromModel(…))`).
 */
async function writeLayoutFile(cwd: string, model: ProjectModel): Promise<void> {
  const abs = join(cwd, LAYOUT_FILE)
  await mkdir(dirname(abs), { recursive: true })
  await writeFile(abs, stringifyYaml(layoutFromModel(model)), 'utf8')
}

async function applyFile(ctx: LayoutCtx): Promise<number> {
  const model = await loadFileModel(ctx.cwd)
  const hints = ctx.hints === undefined ? null : resolveHints(readHintsRaw(ctx), model, true)
  const p = plan(model, hints, ctx.strategy ?? 'tb')
  if (emitPlanOnly(ctx, 'file', model, p)) return 0
  await writeLayoutFile(ctx.cwd, withPositions(model, p.next))
  // 쓰기가 성공한 뒤에만 남긴다 — 실패한 적용의 「되돌리기」는 없는 변경을 되돌린다.
  await writeLayoutUndo(ctx.cwd, undoOf('file', null, p))
  emit(ctx.json, `테이블 ${p.moved.size}개를 이동했습니다 — ${LAYOUT_FILE}`, {
    ok: true,
    target: 'file',
    moved: p.moved.size,
    area: p.area,
    pulled: p.pulled,
  })
  return 0
}

async function revertFile(ctx: LayoutCtx, u: LayoutUndo): Promise<number> {
  const model = await loadFileModel(ctx.cwd)
  const current = new Map(Object.values(model.tables).map((t) => [t.id, t.position]))
  const { restore, skipped } = revertPlan(u, current)
  if (restore.size > 0) await writeLayoutFile(ctx.cwd, withPositions(model, restore))
  await removeLayoutUndo(ctx.cwd)
  emit(ctx.json, revertMessage(restore.size, skipped.length), {
    ok: true,
    target: 'file',
    restored: restore.size,
    skipped,
  })
  return 0
}

// ── server 대상 ─────────────────────────────────────────────────────────────

const SERVER_SUMMARY = '자동 정렬 (CLI)'
const SERVER_REVERT_SUMMARY = '자동 정렬 되돌리기 (CLI)'

type ServerModel = { model: ProjectModel; seq: number }

/** 처음 한 번 + CONFLICT 재시도 한 번. push 와 같은 횟수다. */
const MAX_PUSH_ATTEMPTS = 2

/**
 * 확인 갈래는 `push` 의 삭제 확인(`confirmDeletes`)과 같다. 서버 좌표는 웹의 되돌리기가 닿지 않는
 * 곳이라(그 화면 세션 밖의 변경이다) 적용 전에 묻는다.
 */
async function confirmServer(ctx: LayoutCtx, count: number): Promise<void> {
  if (ctx.yes) return
  note(`테이블 ${count}개의 서버 좌표를 변경합니다.`)
  if (ctx.confirm === undefined) {
    throw new CliError(
      'CANCELLED',
      '확인이 필요한 변경입니다 — 비대화형(--json)에서는 --yes를 함께 주세요',
    )
  }
  if (!(await ctx.confirm('계속할까요?'))) throw new CliError('CANCELLED', '사용자가 취소했습니다')
}

/**
 * 서버 모델을 받아 `positionsFor` 로 새 좌표를 정하고 좌표 op 만 `model.push` 로 보낸다. `CONFLICT`
 * 면 **한 번** 다시 받아 다시 계산한다(push 와 같은 재시도 횟수). 확인은 처음 한 번만 받는다.
 *
 * op 은 `diffModels(서버, 서버 + 새 좌표)` 다 — 좌표만 바꾼 모델의 diff 라 테이블 `position` update
 * 만 나온다. 5000 개(`MAX_OPS_PER_MUTATION`)를 넘으면 보내지 않는다 — 쪼개 보내면 중간 상태가
 * 실시간으로 퍼진다. 보낼 것이 없으면 `seq` 가 null 이다.
 */
async function pushPositions(
  ctx: LayoutCtx,
  connection: Connection,
  summary: string,
  positionsFor: (server: ServerModel) => Map<string, Position>,
): Promise<{ seq: number | null }> {
  const client = await clientFor(ctx)
  let confirmed = false
  let conflict: unknown = null
  // 상한은 루프 조건이 갖는다 — 갈래 안의 조건 하나에 맡기면 그 조건이 빠지는 순간 서버가 앞서는 동안
  // 끝없이 왕복한다.
  for (let attempt = 0; attempt < MAX_PUSH_ATTEMPTS; attempt++) {
    const server = await client.query<ServerModel>('model.get', { projectId: connection.projectId })
    const ops = diffModels(server.model, withPositions(server.model, positionsFor(server)))
    if (ops.length === 0) return { seq: null }
    if (ops.length > MAX_OPS_PER_MUTATION) {
      throw new CliError(
        'VALIDATION',
        `좌표 변경이 ${ops.length}건으로 한 번에 반영할 수 있는 ${MAX_OPS_PER_MUTATION}건을 넘습니다`,
      )
    }
    if (!confirmed) {
      await confirmServer(ctx, ops.length)
      confirmed = true
    }
    try {
      const r = await client.mutate<{ seq: number }>('model.push', {
        projectId: connection.projectId,
        expectedSeq: server.seq,
        ops,
        summary,
      })
      return { seq: r.seq }
    } catch (err) {
      if (!(err instanceof CliError && err.code === 'CONFLICT')) throw err
      conflict = err
      if (attempt + 1 < MAX_PUSH_ATTEMPTS) note('서버가 앞서 있어 다시 계산합니다')
    }
  }
  throw conflict
}

async function applyServer(ctx: LayoutCtx, connection: Connection): Promise<number> {
  // 힌트 파일은 한 번 읽고, 해석은 받은 서버 모델마다 다시 한다 — 재시도 사이에 테이블이 늘거나 줄 수
  // 있다. 끌어오기 알림은 첫 해석에서만 낸다.
  const raw = ctx.hints === undefined ? undefined : readHintsRaw(ctx)
  let announce = true
  const planFor = (model: ProjectModel): Plan => {
    const hints = raw === undefined ? null : resolveHints(raw, model, announce)
    announce = false
    return plan(model, hints, ctx.strategy ?? 'tb')
  }
  if (ctx.dryRun) {
    const server = await (
      await clientFor(ctx)
    ).query<ServerModel>('model.get', {
      projectId: connection.projectId,
    })
    emitPlanOnly(ctx, 'server', server.model, planFor(server.model))
    return 0
  }
  let p: Plan | null = null
  const { seq } = await pushPositions(ctx, connection, SERVER_SUMMARY, (server) => {
    const next = planFor(server.model)
    p = next
    return new Map([...next.moved].map(([id, m]) => [id, m.after]))
  })
  const done = p as Plan | null
  if (seq === null || done === null) {
    emit(ctx.json, '이동할 테이블이 없습니다', {
      ok: true,
      target: 'server',
      moved: 0,
      pulled: done?.pulled ?? [],
    })
    return 0
  }
  await writeLayoutUndo(ctx.cwd, undoOf('server', connection.projectId, done))
  emit(ctx.json, `테이블 ${done.moved.size}개를 이동했습니다 — 서버 (seq ${seq})`, {
    ok: true,
    target: 'server',
    moved: done.moved.size,
    revisionSeq: seq,
    area: done.area,
    pulled: done.pulled,
  })
  return 0
}

async function revertServer(
  ctx: LayoutCtx,
  connection: Connection,
  u: LayoutUndo,
): Promise<number> {
  if (u.projectId !== connection.projectId) {
    throw new CliError(
      'VALIDATION',
      `직전 배치는 다른 프로젝트(${u.projectId ?? '없음'})의 것입니다 — 되돌리지 않았습니다`,
    )
  }
  let skipped: string[] = []
  let restored = 0
  const { seq } = await pushPositions(ctx, connection, SERVER_REVERT_SUMMARY, (server) => {
    const current = new Map(Object.values(server.model.tables).map((t) => [t.id, t.position]))
    const r = revertPlan(u, current)
    skipped = r.skipped
    restored = r.restore.size
    return r.restore
  })
  await removeLayoutUndo(ctx.cwd)
  emit(ctx.json, revertMessage(restored, skipped.length), {
    ok: true,
    target: 'server',
    restored,
    skipped,
    revisionSeq: seq,
  })
  return 0
}

// ── 공통 ───────────────────────────────────────────────────────────────────

function undoOf(target: LayoutTarget, projectId: string | null, p: Plan): LayoutUndo {
  return {
    formatVersion: 1,
    target,
    projectId,
    createdAt: new Date().toISOString(),
    tables: Object.fromEntries(p.moved),
  }
}

/** 변화 없음·`--dry-run` 이면 출력하고 true. 이때는 아무것도 쓰지 않는다. */
function emitPlanOnly(ctx: LayoutCtx, target: LayoutTarget, model: ProjectModel, p: Plan): boolean {
  if (ctx.dryRun) {
    emit(
      ctx.json,
      `테이블 ${p.moved.size}개를 이동합니다 (영역 ${p.area.width}×${p.area.height}) — 적용하지 않았습니다`,
      {
        ok: true,
        dryRun: true,
        target,
        moved: p.moved.size,
        area: p.area,
        pulled: p.pulled,
        tables: namesOf(model, p.next),
      },
    )
    return true
  }
  if (p.moved.size === 0) {
    emit(ctx.json, '이동할 테이블이 없습니다', { ok: true, target, moved: 0, pulled: p.pulled })
    return true
  }
  return false
}

/**
 * `erdd layout` — 배치를 다시 계산해 좌표만 바꾼다. 로컬은 `layout.yaml`, 서버에 연결된 프로젝트는
 * 서버 모델의 `position`(guides/cli.md 「배치 정리 — `erdd layout`」).
 */
export function layout(ctx: LayoutCtx): Promise<number> {
  return run(ctx, async () => {
    if (ctx.hints !== undefined && ctx.strategy !== undefined)
      throw new CliError('USAGE', '--hints 와 --strategy 는 함께 쓸 수 없습니다')
    if (ctx.revert && (ctx.hints !== undefined || ctx.strategy !== undefined || ctx.dryRun))
      throw new CliError('USAGE', '--revert 는 --hints·--strategy·--dry-run 과 함께 쓸 수 없습니다')
    const config = await readConfig(ctx.cwd)

    if (ctx.revert) {
      const u = await readLayoutUndo(ctx.cwd)
      if (u === null) {
        emit(ctx.json, '되돌릴 배치가 없습니다', { ok: true, restored: 0, skipped: [] })
        return 0
      }
      if (ctx.target !== undefined && ctx.target !== u.target) {
        throw new CliError(
          'USAGE',
          `직전 배치는 ${u.target} 대상이었습니다 — --target ${u.target} 로 되돌리거나 --target 을 지정하지 마세요`,
        )
      }
      if (u.target === 'server') return revertServer(ctx, requireConnection(config), u)
      return revertFile(ctx, u)
    }

    const target = resolveTarget(config, ctx.target)
    if (target === 'server') return applyServer(ctx, requireConnection(config))
    return applyFile(ctx)
  })
}
