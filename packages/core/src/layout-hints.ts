import { z } from 'zod'
import type { LayoutCluster } from './layout-engine.js'
import type { ProjectModel } from './model.js'

const DirectionSchema = z.enum(['TB', 'LR'])

const ClusterShape = {
  name: z.string().optional(),
  tables: z.array(z.string()).min(1),
  direction: DirectionSchema.optional(),
}
const HintsShape = {
  direction: DirectionSchema.optional(),
  flow: DirectionSchema.optional(),
  clusters: z.array(z.strictObject(ClusterShape)),
}

/**
 * `erdd layout --hints` 파일. 알 수 없는 키는 오류다 — 에이전트가 오타(`colour`, `cluster`)를 고칠
 * 수 있어야 하므로 조용히 무시하지 않는다.
 */
export const LayoutHintsSchema = z.strictObject(HintsShape)

/** 형식이 틀려도 테이블 검사를 이어 가기 위한 느슨한 판. 오류를 한 번에 전부 모으려는 것이다. */
const LooseHintsSchema = z.object({
  direction: z.unknown().optional(),
  flow: z.unknown().optional(),
  // 원소는 unknown 이다 — 숫자 하나 때문에 통째로 실패하면 나머지 이름 검사를 못 한다. 그 원소는
  // 엄격한 판이 이미 경로와 함께 낸다.
  clusters: z.array(z.object({ name: z.unknown().optional(), tables: z.array(z.unknown()) })),
})

export type LayoutHintIssue = { path: string; message: string }

export type ResolvedHints = {
  /** 힌트 순서 그대로, 「나머지」 묶음(name null)이 있으면 마지막. */
  clusters: LayoutCluster[]
  direction: 'TB' | 'LR'
  flow: 'TB' | 'LR'
  /** 그룹 멤버 일부만 적혀 끌어온 테이블(물리명). */
  pulled: Array<{ groupName: string; clusterLabel: string; tables: string[] }>
}

function joinPath(path: ReadonlyArray<PropertyKey>): string {
  let out = ''
  for (const p of path) {
    if (typeof p === 'number') out += `[${p}]`
    else out += out === '' ? String(p) : `.${String(p)}`
  }
  return out === '' ? '(루트)' : out
}

function zodIssues(error: z.ZodError): LayoutHintIssue[] {
  const out: LayoutHintIssue[] = []
  for (const i of error.issues) {
    if (i.code === 'unrecognized_keys') {
      for (const k of i.keys)
        out.push({ path: joinPath([...i.path, k]), message: '알 수 없는 키입니다' })
      continue
    }
    out.push({ path: joinPath(i.path), message: i.message })
  }
  return out
}

function clusterLabel(name: unknown, index: number): string {
  return typeof name === 'string' && name !== '' ? name : `${index + 1}번째`
}

/**
 * 힌트를 검사하고 엔진의 묶음 목록으로 바꾼다. 오류는 **전부 모아** 돌려준다(형식 오류가 있어도
 * 테이블 이름 검사를 이어 간다).
 *
 * 테이블은 id 또는 물리명으로 가리킨다. 한 테이블 그룹은 한 묶음에만 든다 — 그룹 색상 영역이
 * 멤버 전체를 감싸므로, 멤버가 흩어지면 영역이 다른 묶음을 덮는다. 그래서 멤버 일부만 적으면
 * 나머지를 끌어오고(`pulled`), 두 묶음에 나누어 적으면 거절한다.
 */
export function resolveLayoutHints(
  raw: unknown,
  model: ProjectModel,
): { ok: true; hints: ResolvedHints } | { ok: false; issues: LayoutHintIssue[] } {
  const strict = LayoutHintsSchema.safeParse(raw)
  const issues: LayoutHintIssue[] = strict.success ? [] : zodIssues(strict.error)
  const loose = LooseHintsSchema.safeParse(raw)
  if (!loose.success) {
    if (issues.length === 0) issues.push(...zodIssues(loose.error))
    return { ok: false, issues }
  }
  const clusters = loose.data.clusters

  const byPhysical = new Map<string, string[]>()
  for (const t of Object.values(model.tables)) {
    const list = byPhysical.get(t.physicalName)
    if (list === undefined) byPhysical.set(t.physicalName, [t.id])
    else list.push(t.id)
  }
  const resolve = (ref: string): { id: string } | { error: string } => {
    if (model.tables[ref] !== undefined) return { id: ref }
    const ids = byPhysical.get(ref) ?? []
    if (ids.length === 1) return { id: ids[0]! }
    if (ids.length === 0) {
      // 물리명은 대소문자를 가린다. 에이전트가 소문자로 적는 일이 잦아 무엇이 맞는지 알려 준다.
      const lower = ref.toLowerCase()
      const near = [...byPhysical.keys()].filter((n) => n.toLowerCase() === lower).sort()
      return {
        error:
          near.length > 0
            ? `테이블 ${ref} 이(가) 없습니다 — 대소문자가 다른 ${near.join(', ')} 이 있습니다`
            : `테이블 ${ref} 이(가) 없습니다`,
      }
    }
    return {
      error: `물리명 ${ref} 인 테이블이 여럿입니다 — id 로 가리키세요: ${[...ids].sort().join(', ')}`,
    }
  }

  // 테이블 → 처음 적힌 묶음 번호
  const owner = new Map<string, number>()
  const lists: string[][] = clusters.map(() => [])
  clusters.forEach((c, ci) => {
    c.tables.forEach((ref, ti) => {
      if (typeof ref !== 'string') return
      const r = resolve(ref)
      const path = `clusters[${ci}].tables[${ti}]`
      if ('error' in r) {
        issues.push({ path, message: r.error })
        return
      }
      const prev = owner.get(r.id)
      if (prev !== undefined) {
        issues.push({
          path,
          message:
            prev === ci
              ? `테이블 ${ref} 을(를) 같은 묶음에 두 번 적었습니다`
              : `테이블 ${ref} 이(가) 두 묶음에 들어 있습니다: ${clusterLabel(clusters[prev]!.name, prev)}, ${clusterLabel(c.name, ci)}`,
        })
        return
      }
      owner.set(r.id, ci)
      lists[ci]!.push(r.id)
    })
  })

  // 그룹 → 그 멤버가 적힌 묶음들
  const groupClusters = new Map<string, Set<number>>()
  for (const [id, ci] of owner) {
    const g = model.tables[id]!.groupId
    if (g === null || model.tableGroups[g] === undefined) continue
    const set = groupClusters.get(g) ?? new Set<number>()
    set.add(ci)
    groupClusters.set(g, set)
  }
  const groupIds = [...groupClusters.keys()].sort((a, b) => {
    const na = model.tableGroups[a]!.name
    const nb = model.tableGroups[b]!.name
    return na !== nb ? (na < nb ? -1 : 1) : a < b ? -1 : 1
  })
  const pulled: ResolvedHints['pulled'] = []
  for (const g of groupIds) {
    const where = [...groupClusters.get(g)!].sort((a, b) => a - b)
    const groupName = model.tableGroups[g]!.name
    if (where.length > 1) {
      issues.push({
        path: 'clusters',
        message: `그룹 ${groupName} 의 멤버가 여러 묶음에 나뉘어 있습니다: ${where.map((ci) => clusterLabel(clusters[ci]!.name, ci)).join(', ')} — 한 그룹은 한 묶음에 둡니다`,
      })
      continue
    }
    const ci = where[0]!
    const missing = Object.values(model.tables)
      .filter((t) => t.groupId === g && !owner.has(t.id))
      .sort((a, b) =>
        a.physicalName !== b.physicalName
          ? a.physicalName < b.physicalName
            ? -1
            : 1
          : a.id < b.id
            ? -1
            : 1,
      )
    if (missing.length === 0) continue
    for (const t of missing) {
      owner.set(t.id, ci)
      lists[ci]!.push(t.id)
    }
    pulled.push({
      groupName,
      clusterLabel: clusterLabel(clusters[ci]!.name, ci),
      tables: missing.map((t) => t.physicalName),
    })
  }

  if (issues.length > 0 || !strict.success) return { ok: false, issues }

  const hints = strict.data
  const out: LayoutCluster[] = hints.clusters.map((c, ci) => ({
    name: c.name ?? null,
    tableIds: lists[ci]!,
    ...(c.direction === undefined ? {} : { direction: c.direction }),
  }))
  const rest = Object.keys(model.tables)
    .filter((id) => !owner.has(id))
    .sort()
  if (rest.length > 0) out.push({ name: null, tableIds: rest })
  return {
    ok: true,
    hints: {
      clusters: out,
      direction: hints.direction ?? 'TB',
      flow: hints.flow ?? 'LR',
      pulled,
    },
  }
}
