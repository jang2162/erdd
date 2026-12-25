import { createHash } from 'node:crypto'
import { TRPCError } from '@trpc/server'
import { ReasonError } from '../errors.js'
import { eq, inArray } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import {
  formatLibraryFileIssues,
  materializeLibraryImport,
  parseLibraryFile,
  planLibraryImport,
  summarizeLibraryImport,
  type LibraryImportSummary,
  type LibraryImportWrites,
} from '@erdd/core'
import type { LibraryScope } from '../system.js'
import type { OrgTx } from '../tenant.js'
import { resourceItems, resourceLibraries } from '../db/schema.js'
import { loadLibraryItems } from './promote.js'
import { parsePayload, requireLibraryWrite, requireScopeWrite } from './resource-library.js'

type Actor = { id: string; role: 'admin' | 'user' }

export type LibraryImportInput = {
  target:
    | { libraryId: string }
    | { create: { scope: 'global' | 'org'; orgId?: string; name: string; description: string } }
  text: string
  prune: boolean
  includeStale: boolean
  dryRun: boolean
  expectedStateHash?: string
}
export type LibraryImportResponse = {
  libraryId: string | null
  applied: boolean
  stateHash: string
  summary: LibraryImportSummary
}

/** 한 번에 넣는 행 수 — 행당 파라미터 6개라 Postgres 한도(65535)보다 넉넉히 작게. */
const CHUNK = 1000

/**
 * 미리보기 → 적용 사이에 라이브러리가 바뀌었는지 판정하는 값. (id, version) 전체를 id 오름차순으로
 * 이어 해시한다 — 항목이 5만 건이어도 클라가 들고 다니는 것은 64자다.
 */
export function libraryStateHash(items: readonly { id: string; version: number }[]): string {
  const hash = createHash('sha256')
  for (const it of [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)))
    hash.update(`${it.id}:${it.version}\n`)
  return hash.digest('hex')
}

/**
 * 파일 → 라이브러리 갱신 병합(guides/shared-resources.md 「파일 내보내기·가져오기」).
 * 파일은 텍스트로 받아 여기서 파싱한다 — 클라가 파싱한 구조를 믿지 않는다.
 * 한 번의 가져오기는 한 트랜잭션이고 전부 아니면 전무다.
 */
export async function runLibraryImport(
  /** 넣을 곳의 문. 새로 만들 때는 그 조직(또는 전역), 있는 라이브러리면 그 라이브러리의 것이다. */
  scope: LibraryScope,
  actor: Actor,
  input: LibraryImportInput,
): Promise<LibraryImportResponse> {
  // 권한 확인을 파일 파싱보다 먼저 한다 — 그러지 않으면 토큰만 있는 권한 없는 계정도 최대 16MiB
  // YAML 을 동기 파싱(이벤트 루프 점유)시킬 수 있다. 권한 판정에는 파일 내용이 필요 없다.
  const { target } = input
  await scope.run(async (tx) => {
    if ('create' in target) await requireScopeWrite(tx, target.create.scope, scope.orgId, actor)
    else await requireLibraryWrite(tx, target.libraryId, actor)
  })

  const parsed = parseLibraryFile(input.text, 'source')
  if (!parsed.ok) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: [
        `라이브러리 파일 오류 ${parsed.issues.length}건`,
        ...formatLibraryFileIssues(parsed.issues),
      ].join('\n'),
    })
  }
  const doc = parsed.doc
  const opts = { prune: input.prune, includeStale: input.includeStale }

  if ('create' in target) {
    const { create } = target
    const plan = planLibraryImport([], doc, null)
    const response = { stateHash: libraryStateHash([]), summary: summarizeLibraryImport(plan, []) }
    if (input.dryRun) return { libraryId: null, applied: false, ...response }
    const libraryId = uuidv7()
    await scope.run(async (tx) => {
      await tx.insert(resourceLibraries).values({
        id: libraryId,
        scope: create.scope,
        orgId: scope.orgId,
        name: create.name,
        description: create.description,
      })
      await writeImport(
        tx,
        { id: libraryId, orgId: scope.orgId },
        materializeLibraryImport(plan, opts, uuidv7),
      )
    })
    return { libraryId, applied: true, ...response }
  }

  const { libraryId } = target
  const library = { id: libraryId, orgId: scope.orgId }
  if (input.dryRun) {
    const items = await scope.run((tx) => loadLibraryItems(tx, libraryId))
    const plan = planLibraryImport(items, doc, libraryId)
    return {
      libraryId,
      applied: false,
      stateHash: libraryStateHash(items),
      summary: summarizeLibraryImport(plan, items),
    }
  }
  return scope.run(async (tx) => {
    // 라이브러리 행을 먼저 잠그고 그 뒤에 항목을 읽는다 — 가져오기끼리의 동시 삽입(동명 중복)이 여기서
    // 직렬화된다. 항목을 락 전에 읽으면 계획이 낡은 목록으로 「추가」를 세운다.
    const locked = await tx
      .select({ id: resourceLibraries.id })
      .from(resourceLibraries)
      .where(eq(resourceLibraries.id, libraryId))
      .for('update')
    if (locked.length === 0)
      throw new TRPCError({ code: 'NOT_FOUND', message: '라이브러리를 찾을 수 없습니다' })
    // 항목도 잠근다 — 잠그지 않으면 동시 items.update 를 같은 버전 번호로 덮어쓴다(가져오기가 v1을
    // 읽은 뒤 items.update 가 v2=A 를 커밋하고, 가져오기가 그 위에 버전 조건 없이 v2=B 를 쓰면 v2 가
    // 두 값을 가리키게 된다). promote(항목 → 라이브러리)와 잠금 순서가 반대라 겹치는 항목에서는
    // 교착(40P01)이 날 수 있다 — 안전한 실패, guides/shared-resources.md 「파일 내보내기·가져오기」
    // 알려진 한계.
    const items = await loadLibraryItems(tx, libraryId).for('update')
    const stateHash = libraryStateHash(items)
    if (input.expectedStateHash !== undefined && input.expectedStateHash !== stateHash) {
      throw new ReasonError({
        code: 'CONFLICT',
        reason: 'library_changed',
        message: '미리보기 이후 라이브러리가 바뀌었습니다 — 다시 미리보기 하세요',
      })
    }
    const plan = planLibraryImport(items, doc, libraryId)
    await writeImport(tx, library, materializeLibraryImport(plan, opts, uuidv7))
    return { libraryId, applied: true, stateHash, summary: summarizeLibraryImport(plan, items) }
  })
}

async function writeImport(
  tx: OrgTx,
  library: { id: string; orgId: string | null },
  writes: LibraryImportWrites,
): Promise<void> {
  if (writes.inserts.length + writes.updates.length + writes.removes.length === 0) return
  const now = new Date()
  // 쓰기 직전에 종류별 스키마로 한 번 더 검증한다 — 병합 결과가 완전값인지(원천 파일의 부분 필드 + 기본값).
  for (let i = 0; i < writes.inserts.length; i += CHUNK) {
    await tx.insert(resourceItems).values(
      writes.inserts.slice(i, i + CHUNK).map((row) => ({
        id: row.id,
        orgId: library.orgId,
        libraryId: library.id,
        kind: row.kind,
        payload: parsePayload(row.kind, row.payload),
        version: 1,
      })),
    )
  }
  for (const u of writes.updates) {
    await tx
      .update(resourceItems)
      .set({ payload: parsePayload(u.kind, u.payload), version: u.version, updatedAt: now })
      .where(eq(resourceItems.id, u.id))
  }
  for (let i = 0; i < writes.removes.length; i += CHUNK) {
    await tx
      .delete(resourceItems)
      .where(inArray(resourceItems.id, writes.removes.slice(i, i + CHUNK)))
  }
  await tx
    .update(resourceLibraries)
    .set({ updatedAt: now })
    .where(eq(resourceLibraries.id, library.id))
}
