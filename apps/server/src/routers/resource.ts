import { TRPCError } from '@trpc/server'
import { and, asc, count, eq, isNull, or, sql, type SQL } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { z } from 'zod'
import {
  deepEqual,
  diffModels,
  exportLibraryFile,
  MAX_OPS_PER_MUTATION,
  OpApplyError,
  RESOURCE_KINDS,
  type ProjectModel,
  type ResourceKind,
} from '@erdd/core'
import { resourceItems, resourceLibraries } from '../db/schema.js'
import { requireProjectAccess } from '../services/perm.js'
import {
  loadLibraryItemPage,
  parsePayload,
  requireItemWrite,
  requireLibraryRead,
  requireLibraryWrite,
  requireScopeWrite,
} from '../services/resource-library.js'
import { emptyOutcome, loadLibraryItems, runPromoteInTx } from '../services/promote.js'
import type { LibraryScope, Tenants } from '../system.js'
import { mutateAndPublish } from '../services/mutate-publish.js'
import { runLibraryImport } from '../services/library-import.js'
import type { OrgTx } from '../tenant.js'
import { apiProcedure, authedProcedure, router } from '../trpc.js'

const KindEnum = z.enum(RESOURCE_KINDS)

/** 종류 하나의 항목 수. left join 이라 항목이 없는 라이브러리는 0 이다. */
function kindCount(kind: ResourceKind) {
  return sql<number>`count(${resourceItems.id}) filter (where ${resourceItems.kind} = ${kind})`.mapWith(
    Number,
  )
}

/**
 * 라이브러리 목록 + 항목 수. where 조건은 호출부가 만든다.
 * `itemCount` 는 CLI(`dict list`·`library list`)와 웹의 라이브러리 목록 행(관리 화면·에디터 공용 리소스 패널)이
 * 쓰고, `countsByKind` 는 관리 화면 조회 모달의 탭 제목·빈 탭 표시가 쓴다. 둘 다 같은 조인·같은 그룹에서 세므로 합이 어긋나지 않는다.
 */
async function listWithCounts(db: OrgTx, where: SQL | undefined) {
  const rows = await db
    .select({
      id: resourceLibraries.id,
      scope: resourceLibraries.scope,
      orgId: resourceLibraries.orgId,
      name: resourceLibraries.name,
      description: resourceLibraries.description,
      updatedAt: resourceLibraries.updatedAt,
      itemCount: count(resourceItems.id),
      domainCount: kindCount('domain'),
      wordCount: kindCount('word'),
      termCount: kindCount('term'),
      customFieldCount: kindCount('customField'),
    })
    .from(resourceLibraries)
    .leftJoin(resourceItems, eq(resourceItems.libraryId, resourceLibraries.id))
    .where(where)
    .groupBy(resourceLibraries.id)
    .orderBy(asc(resourceLibraries.createdAt))
  return rows.map(({ domainCount, wordCount, termCount, customFieldCount, ...row }) => ({
    ...row,
    countsByKind: {
      domain: domainCount,
      word: wordCount,
      term: termCount,
      customField: customFieldCount,
    } satisfies Record<ResourceKind, number>,
  }))
}

/** 라이브러리를 새로 만들 곳의 문. 조직이면 멤버여야 한다. 쓰기 권한은 `requireScopeWrite` 가 본다. */
async function targetScope(
  tenants: Tenants,
  target: { scope: 'global' | 'org'; orgId?: string | undefined },
): Promise<LibraryScope> {
  if (target.scope === 'global') return { orgId: null, run: tenants.global.run }
  if (!target.orgId) throw new TRPCError({ code: 'BAD_REQUEST', message: '조직 id가 필요합니다' })
  return tenants.forOrg(target.orgId, '조직 리소스 관리 권한이 없습니다')
}

export const resourceRouter = router({
  library: router({
    // CLI(erdd library)가 토큰으로 부른다 — guides/cli.md 「액세스 토큰 인증」.
    list: apiProcedure
      .input(z.object({ scope: z.enum(['global', 'org']), orgId: z.string().uuid().optional() }))
      .query(async ({ ctx, input }) => {
        if (input.scope === 'org' && !input.orgId) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: '조직 id가 필요합니다' })
        }
        // 클라가 역할 조합식을 재현하지 않도록 쓰기 가능 여부를 서버가 판정해 싣는다(listForProject 와 같다).
        if (input.scope === 'global') {
          const rows = await ctx.tenants.global.run((tx) =>
            listWithCounts(tx, eq(resourceLibraries.scope, 'global')),
          )
          return rows.map((row) => ({ ...row, canWrite: ctx.user.role === 'admin' }))
        }
        const tenant = await ctx.tenants.forOrg(input.orgId!, '조직 리소스 접근 권한이 없습니다')
        const { role } = tenant.member
        const rows = await tenant.run((tx) =>
          listWithCounts(
            tx,
            and(eq(resourceLibraries.scope, 'org'), eq(resourceLibraries.orgId, input.orgId!)),
          ),
        )
        return rows.map((row) => ({ ...row, canWrite: role === 'owner' || role === 'admin' }))
      }),

    // CLI(erdd dict)가 토큰으로 부른다 — guides/cli.md 「액세스 토큰 인증」.
    listForProject: apiProcedure
      .input(z.object({ projectId: z.string().uuid() }))
      .query(async ({ ctx, input }) => {
        const tenant = await ctx.tenants.forProject(input.projectId)
        const { access, rows } = await tenant.run(async (tx) => ({
          access: await requireProjectAccess(tx, input.projectId, ctx.user.id, 'view'),
          rows: await listWithCounts(
            tx,
            or(
              and(eq(resourceLibraries.scope, 'global'), isNull(resourceLibraries.orgId)),
              eq(resourceLibraries.orgId, tenant.orgId),
            ),
          ),
        }))
        // 클라가 역할 조합식을 재현하지 않도록 쓰기 가능 여부를 서버가 판정해 싣는다.
        // 목록의 조직 라이브러리는 전부 이 프로젝트의 조직 것이다.
        const isServiceAdmin = ctx.user.role === 'admin'
        const isOrgManager = access.orgRole === 'owner' || access.orgRole === 'admin'
        return rows.map((row) => ({
          ...row,
          canWrite: row.scope === 'global' ? isServiceAdmin : isOrgManager,
        }))
      }),

    create: authedProcedure
      .input(
        z.object({
          scope: z.enum(['global', 'org']),
          orgId: z.string().uuid().optional(),
          name: z.string().min(1).max(100),
          description: z.string().max(500).default(''),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const scope = await targetScope(ctx.tenants, input)
        return scope.run(async (tx) => {
          await requireScopeWrite(tx, input.scope, scope.orgId, ctx.user)
          const [row] = await tx
            .insert(resourceLibraries)
            .values({
              id: uuidv7(),
              scope: input.scope,
              orgId: scope.orgId,
              name: input.name,
              description: input.description,
            })
            .returning()
          return row!
        })
      }),

    update: authedProcedure
      .input(
        z.object({
          libraryId: z.string().uuid(),
          name: z.string().min(1).max(100).optional(),
          description: z.string().max(500).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const library = await ctx.tenants.forLibrary(input.libraryId)
        await library.run(async (tx) => {
          await requireLibraryWrite(tx, input.libraryId, ctx.user)
          await tx
            .update(resourceLibraries)
            .set({
              ...(input.name === undefined ? {} : { name: input.name }),
              ...(input.description === undefined ? {} : { description: input.description }),
              updatedAt: new Date(),
            })
            .where(eq(resourceLibraries.id, input.libraryId))
        })
        return { ok: true as const }
      }),

    remove: authedProcedure
      .input(z.object({ libraryId: z.string().uuid() }))
      .mutation(async ({ ctx, input }) => {
        const library = await ctx.tenants.forLibrary(input.libraryId)
        await library.run(async (tx) => {
          await requireLibraryWrite(tx, input.libraryId, ctx.user)
          await tx.delete(resourceLibraries).where(eq(resourceLibraries.id, input.libraryId))
        })
        return { ok: true as const }
      }),

    // 배포 파일로 내보낸다 — 읽을 수 있으면 누구나(배포 목적). CLI(erdd library export)가 토큰으로 부른다.
    export: apiProcedure
      .input(z.object({ libraryId: z.string().uuid() }))
      .query(async ({ ctx, input }) => {
        const scope = await ctx.tenants.forLibrary(input.libraryId)
        const { library, items } = await scope.run(async (tx) => ({
          library: await requireLibraryRead(tx, input.libraryId, ctx.user),
          items: await loadLibraryItems(tx, input.libraryId),
        }))
        return { libraryId: library.id, name: library.name, ...exportLibraryFile(library, items) }
      }),

    // CLI(erdd library import)가 토큰으로 부른다 — guides/cli.md 「액세스 토큰 인증」.
    import: apiProcedure
      .input(
        z.object({
          target: z.union([
            z.object({ libraryId: z.string().uuid() }),
            z.object({
              create: z.object({
                scope: z.enum(['global', 'org']),
                orgId: z.string().uuid().optional(),
                name: z.string().min(1).max(100),
                description: z.string().max(500).default(''),
              }),
            }),
          ]),
          text: z.string().max(16 * 1024 * 1024),
          prune: z.boolean().default(false),
          includeStale: z.boolean().default(false),
          dryRun: z.boolean().default(false),
          expectedStateHash: z.string().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const { target } = input
        const scope =
          'create' in target
            ? await targetScope(ctx.tenants, target.create)
            : await ctx.tenants.forLibrary(target.libraryId)
        return runLibraryImport(scope, ctx.user, input)
      }),
  }),

  items: router({
    // CLI(erdd dict)가 토큰으로 부른다 — guides/cli.md 「액세스 토큰 인증」.
    list: apiProcedure
      .input(z.object({ libraryId: z.string().uuid() }))
      .query(async ({ ctx, input }) => {
        const library = await ctx.tenants.forLibrary(input.libraryId)
        // CLI dict push 가 이 결과로 planPromote 를 돌려 expected* 를 채운다 — 서버 재계산과 같은
        // 조회·정렬이어야 하므로 loadLibraryItems 를 쓴다(guides/shared-resources.md 「요청·승인 큐」).
        return library.run(async (tx) => {
          await requireLibraryRead(tx, input.libraryId, ctx.user)
          return loadLibraryItems(tx, input.libraryId)
        })
      }),

    // 관리 화면 조회 모달 전용 — 세션만 받는다. 토큰 소비처가 없으므로 apiProcedure 로 열지 않는다
    // (guides/cli.md 「액세스 토큰 인증」 — 토큰에 여는 것은 명시적 opt-in).
    page: authedProcedure
      .input(
        z.object({
          libraryId: z.string().uuid(),
          kind: KindEnum,
          query: z.string().max(200).optional(),
          offset: z.number().int().min(0),
          limit: z.number().int().min(1).max(200),
        }),
      )
      .query(async ({ ctx, input }) => {
        // items.list 와 같은 판정이다 — 한쪽만 고치면 볼 수 없는 라이브러리가 다른 경로로 샌다.
        const library = await ctx.tenants.forLibrary(input.libraryId)
        return library.run(async (tx) => {
          await requireLibraryRead(tx, input.libraryId, ctx.user)
          return loadLibraryItemPage(tx, input)
        })
      }),

    create: authedProcedure
      .input(
        z.object({
          libraryId: z.string().uuid(),
          kind: KindEnum,
          payload: z.unknown(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const library = await ctx.tenants.forLibrary(input.libraryId)
        return library.run(async (tx) => {
          await requireLibraryWrite(tx, input.libraryId, ctx.user)
          const payload = parsePayload(input.kind, input.payload)
          const row = (
            await tx
              .insert(resourceItems)
              .values({
                id: uuidv7(),
                orgId: library.orgId,
                libraryId: input.libraryId,
                kind: input.kind,
                payload,
                version: 1,
              })
              // 답에 그대로 나가므로 열을 적는다.
              .returning({
                id: resourceItems.id,
                libraryId: resourceItems.libraryId,
                kind: resourceItems.kind,
                payload: resourceItems.payload,
                version: resourceItems.version,
                createdAt: resourceItems.createdAt,
                updatedAt: resourceItems.updatedAt,
              })
          )[0]!
          await tx
            .update(resourceLibraries)
            .set({ updatedAt: new Date() })
            .where(eq(resourceLibraries.id, input.libraryId))
          return row
        })
      }),

    update: authedProcedure
      .input(z.object({ itemId: z.string().uuid(), payload: z.unknown() }))
      .mutation(async ({ ctx, input }) => {
        const library = await ctx.tenants.forLibraryItem(input.itemId)
        return library.run(async (tx) => {
          const item = await requireItemWrite(tx, input.itemId, ctx.user)
          const payload = parsePayload(item.kind, input.payload)
          // 같은 값 저장이 전 프로젝트에 재동기화 알림을 뿌리지 않도록 실제 변경일 때만 올린다.
          if (deepEqual(item.payload, payload)) return { ok: true as const, version: item.version }
          const version = item.version + 1
          await tx
            .update(resourceItems)
            .set({ payload, version, updatedAt: new Date() })
            .where(eq(resourceItems.id, input.itemId))
          await tx
            .update(resourceLibraries)
            .set({ updatedAt: new Date() })
            .where(eq(resourceLibraries.id, item.libraryId))
          return { ok: true as const, version }
        })
      }),

    remove: authedProcedure
      .input(z.object({ itemId: z.string().uuid() }))
      .mutation(async ({ ctx, input }) => {
        const library = await ctx.tenants.forLibraryItem(input.itemId)
        await library.run(async (tx) => {
          await requireItemWrite(tx, input.itemId, ctx.user)
          await tx.delete(resourceItems).where(eq(resourceItems.id, input.itemId))
        })
        return { ok: true as const }
      }),
  }),

  /**
   * 프로젝트 사전 항목을 라이브러리로 올린다(fork의 반대 방향).
   *
   * 라이브러리 쓰기와 프로젝트 origin 갱신이 한 트랜잭션이다 — runMutation의 prepare 훅이
   * 프로젝트 행 락 안에서 돌고, 라이브러리 항목은 FOR UPDATE로 잠근 뒤 그 값으로 계획을
   * 세운다. 이 락이 보장하는 것은 "이미 존재하는 항목에 대한 갱신을 직렬화하고, 계획이 잠근
   * 행의 값과 항상 일치한다"까지다 — 두 가지 한계가 있다.
   * (1) READ COMMITTED에서 FOR UPDATE는 기존 행만 잠그고 INSERT는 막지 않으므로, 서로 다른
   *     두 프로젝트가 동시에 같은 라이브러리로 같은 이름의 신규 항목을 승격하면 동명 항목이
   *     두 개 생길 수 있다(버전 경합이 아니라 동시 삽입 경합).
   * (2) 데드락 경로가 원리상 없지는 않다 — 이 프로시저는 (라이브러리 항목 행들 →
   *     resourceLibraries.updatedAt 갱신) 순서로 잠그는데, library.remove는 반대로
   *     (resourceLibraries 행 → cascade로 지워지는 항목 행들) 순서로 잠근다. 두 트랜잭션이
   *     맞물리면 Postgres가 40P01로 한쪽을 중단시키며 끝난다 — 데이터 훼손은 없고
   *     재시도하면 된다. 드물고(같은 라이브러리를 지우는 동시에 승격) 안전하게 실패한다.
   *
   * payload는 클라에서 받지 않는다. 서버가 트랜잭션 안에서 모델을 다시 읽어 계획을
   * 재계산하고, 클라가 본 상태(상태·대상 항목·대상 버전)와 다른 항목만 건너뛴다.
   *
   * 본문은 `runPromoteInTx`에 있다.
   */
  // CLI(erdd dict)가 토큰으로 부른다 — guides/cli.md 「액세스 토큰 인증」.
  promote: apiProcedure
    .input(
      z.object({
        projectId: z.string().uuid(),
        libraryId: z.string().uuid(),
        entries: z
          .array(
            z.object({
              entityId: z.string().uuid(),
              expectedStatus: z.enum(['new', 'update', 'name-match']),
              expectedTargetItemId: z.string().uuid().nullable(),
              expectedTargetVersion: z.number().int().nullable(),
            }),
          )
          .min(1)
          .max(MAX_OPS_PER_MUTATION),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const tenant = await ctx.tenants.forProject(input.projectId)
      await tenant.run((tx) => requireProjectAccess(tx, input.projectId, ctx.user.id, 'edit'))
      const libraryScope = await ctx.tenants.forLibrary(input.libraryId)
      const library = await libraryScope.run((tx) =>
        requireLibraryWrite(tx, input.libraryId, ctx.user),
      )
      // 전역은 서비스 관리자만 requireLibraryWrite를 통과한다. 조직은 반드시 이 프로젝트의
      // 조직이어야 한다 — 없으면 두 조직에 속한 사용자가 남의 조직으로 사전을 흘릴 수 있다.
      if (library.scope === 'org' && library.orgId !== tenant.orgId) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: '이 프로젝트의 조직 라이브러리가 아닙니다',
        })
      }

      const outcome = emptyOutcome()
      const state: { next: ProjectModel | null } = { next: null }

      try {
        // 전역 라이브러리는 이 조직의 트랜잭션에서 쓸 수 없다. 프로젝트와 한 트랜잭션이어야 하므로 전역의 것으로 함께 고친다.
        const scope = library.scope === 'global' ? ctx.tenants.global : tenant
        const { seq } = await mutateAndPublish(scope, ctx.hub, {
          projectId: input.projectId,
          actorUserId: ctx.user.id,
          actorName: ctx.user.name,
          source: ctx.authKind === 'token' ? 'cli' : 'web',
          prepare: async (tx, model) => {
            state.next = await runPromoteInTx(tx, {
              library,
              model,
              entries: input.entries,
              outcome,
            })
          },
          deriveOps: (model) => (state.next ? diffModels(model, state.next) : []),
          summary: `공용 리소스 승격 — ${library.name}`,
        })
        return { seq, ...outcome }
      } catch (err) {
        if (err instanceof OpApplyError) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: err.message })
        }
        throw err
      }
    }),
})
