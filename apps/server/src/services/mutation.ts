import { desc, eq, sql } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { uuidv7 } from 'uuidv7'
import {
  applyOps,
  COLLECTION_BY_KIND,
  type EntityKind,
  type Op,
  type ProjectModel,
} from '@erdd/core'
import { revisions } from '../db/schema.js'
import type { OrgTx } from '../tenant.js'
import { loadProjectModel, persistOps } from './model-store.js'

const KIND_LABEL: Record<EntityKind, string> = {
  table: '테이블',
  column: '컬럼',
  relationship: '관계',
  index: '인덱스',
  note: '메모',
  tableGroup: '그룹',
  domain: '도메인',
  word: '단어',
  term: '용어',
  customField: '커스텀 항목',
}
const ACTION_LABEL = { create: '생성', update: '수정', delete: '삭제' } as const

export function summarizeOps(ops: readonly Op[]): string {
  const first = ops[0]!
  const head = `${KIND_LABEL[first.entity]} ${ACTION_LABEL[first.action]}`
  return ops.length === 1 ? head : `${head} 외 ${ops.length - 1}건`
}

/** update.from / delete.before를 서버의 현재 값으로 재기록한다(Revision 로그의 정확성 보장). */
function withAuthoritativeHistory(model: ProjectModel, ops: readonly Op[]): Op[] {
  return ops.map((op) => {
    const collection = model[COLLECTION_BY_KIND[op.entity]] as Record<
      string,
      Record<string, unknown>
    >
    const current = Object.hasOwn(collection, op.entityId) ? collection[op.entityId] : undefined
    if (op.action === 'update' && current) {
      const changes: Record<string, { from: unknown; to: unknown }> = {}
      for (const [prop, change] of Object.entries(op.changes)) {
        changes[prop] = { from: current[prop], to: change.to }
      }
      return { ...op, changes }
    }
    if (op.action === 'delete' && current) return { ...op, before: current }
    return op
  })
}

export async function currentSeq(tx: OrgTx, projectId: string): Promise<number> {
  const rows = await tx
    .select({ seq: revisions.seq })
    .from(revisions)
    .where(eq(revisions.projectId, projectId))
    .orderBy(desc(revisions.seq))
    .limit(1)
  return rows[0]?.seq ?? 0
}

/**
 * 단일 변경 경로. 트랜잭션 콜백 안에서 호출한다.
 * deriveOps가 빈 배열을 반환하면(변경 없음) Revision 없이 현재 seq를 반환한다.
 * `orgId` 는 잠근 프로젝트 행의 것이다 — 실시간 채널의 이름이 된다.
 * 반환하는 ops는 withAuthoritativeHistory를 거친 최종본이다(브로드캐스트가 이 값을 그대로 쓴다).
 * applyOps의 OpApplyError는 그대로 throw하므로 호출부가 BAD_REQUEST로 매핑한다.
 */
export async function runMutation(
  tx: OrgTx,
  args: {
    projectId: string
    actorUserId: string
    source: 'web' | 'cli' | 'system'
    /**
     * 락 획득·모델 로드 뒤, deriveOps 앞에 같은 트랜잭션에서 실행한다.
     * 모델 밖 테이블(예: 공용 리소스 라이브러리)을 프로젝트 행 락 안에서 함께 쓰기 위한 훅이다.
     * 여기서 던지면 모델 변경과 함께 롤백된다.
     */
    prepare?: (tx: OrgTx, model: ProjectModel) => Promise<void>
    deriveOps: (model: ProjectModel, seq: number) => Op[]
    summary?: string
  },
): Promise<{ orgId: string; seq: number; ops: Op[] }> {
  const locked = await tx.execute<{ org_id: string }>(
    sql`SELECT org_id FROM projects WHERE id = ${args.projectId} FOR UPDATE`,
  )
  const orgId = locked.rows[0]?.org_id
  if (orgId === undefined) {
    throw new TRPCError({ code: 'NOT_FOUND', message: '프로젝트를 찾을 수 없습니다' })
  }
  const model = await loadProjectModel(tx, args.projectId)
  if (args.prepare) await args.prepare(tx, model)
  // seq를 먼저 읽는다 — deriveOps가 낙관적 동시성 검사(CLI push의 expectedSeq)에 쓴다.
  // 둘 다 같은 락 안의 읽기라 순서는 결과에 영향이 없다.
  const seqNow = await currentSeq(tx, args.projectId)
  const ops = args.deriveOps(model, seqNow)
  if (ops.length === 0) return { orgId, seq: seqNow, ops: [] }
  const authoritative = withAuthoritativeHistory(model, ops)
  applyOps(model, authoritative) // OpApplyError → 호출부가 매핑
  await persistOps(tx, { orgId, projectId: args.projectId }, authoritative)
  const seq = seqNow + 1
  await tx.insert(revisions).values({
    id: uuidv7(),
    orgId,
    projectId: args.projectId,
    seq,
    actorUserId: args.actorUserId,
    source: args.source,
    ops: authoritative,
    summary: args.summary ?? summarizeOps(authoritative),
  })
  return { orgId, seq, ops: authoritative }
}
