import { HttpProblem } from '@sillplate/http'
import { TRPCError } from '@trpc/server'
import { and, eq, isNull } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { z } from 'zod'
import { insertUser } from '../accounts/create.js'
import { ReasonError } from '../errors.js'
import { inLoginTransaction, type DbOrTx } from '../db/client.js'
import { isUniqueViolation } from '../db/errors.js'
import { invitations, members, organizations, users } from '../db/schema.js'
import { hashToken } from '../auth/token.js'
import { normalizeEmail } from '../services/accounts.js'
import { LinkDeadError, assertLive, issueToken, tokenExpiry } from '../services/one-time-token.js'
import { limitLinks } from '../services/attempts.js'
import { requireOrgManager } from '../services/perm.js'
import { authedProcedure, publicProcedure, router } from '../trpc.js'

/**
 * 토큰으로 살아 있는 초대를 찾는다. **없는 토큰과 기한이 지난 토큰을 같은 문구로 거절한다** —
 * 문구가 갈리면 임의 토큰을 던져 "그 초대가 존재하는가"를 물을 수 있게 된다(존재 오라클).
 */
async function findLiveInvitation(db: DbOrTx, token: string) {
  const row = (
    await db
      .select()
      .from(invitations)
      .where(eq(invitations.tokenHash, hashToken(token)))
  )[0]
  if (!row)
    throw new LinkDeadError({
      code: 'BAD_REQUEST',
      message: '만료되었거나 유효하지 않은 링크입니다',
      reason: 'link_expired',
    })
  assertLive(row)
  return row
}

export const invitationRouter = router({
  create: authedProcedure
    .input(
      z.object({
        orgId: z.string().uuid(),
        email: z.string().email(),
        orgRole: z.enum(['admin', 'member']),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await requireOrgManager(ctx.loginDb, input.orgId, ctx.user.id)
      // 없는 조직은 여기 도달하지 않는다 — requireOrgManager가 멤버를 못 찾아 FORBIDDEN을 먼저
      // 던진다. 404를 따로 두지 않는 것이 의도다: 404와 403이 갈리면 임의 orgId를 던져
      // "그 조직이 존재하는가"를 물을 수 있게 된다(존재 오라클).
      const org = (
        await ctx.loginDb.select().from(organizations).where(eq(organizations.id, input.orgId))
      )[0]
      if (org?.kind === 'personal') {
        throw new TRPCError({ code: 'FORBIDDEN', message: '개인 조직에는 초대를 만들 수 없습니다' })
      }
      const email = normalizeEmail(input.email)
      const existing = (
        await ctx.loginDb
          .select({ id: users.id, isActive: users.isActive })
          .from(users)
          .where(eq(users.email, email))
      )[0]
      if (existing) {
        // 안내는 대상의 활성 여부로 갈린다. **비활성 계정에 "멤버 추가를 쓰세요"는 막다른
        // 길이다** — `org.members.add`는 `isActive = true`인 사용자만 찾으므로 그 이메일에
        // 404("계정을 찾을 수 없습니다. 초대 링크를 보내세요.")를 낸다(실측). 초대가 가리킨 경로가
        // 그 사용자에 대해서만 닫혀 있는 것이고, 조직 매니저에게는 활성화 권한도 없다.
        // 그래서 갈 수 있는 유일한 다음 행동(서비스 관리자에게 활성화 요청)을 문구로 낸다.
        // `add`의 `isActive` 필터는 기존 동작이고 의도가 있어 건드리지 않는다.
        throw new TRPCError({
          code: 'CONFLICT',
          message: existing.isActive
            ? '이미 계정이 있습니다. 멤버에 추가하세요.'
            : '비활성 계정입니다. 서비스 관리자에게 활성화를 요청하세요.',
        })
      }
      const { plain, hash } = issueToken()
      const id = uuidv7()
      const expiresAt = tokenExpiry()
      await ctx.loginDb.transaction(async (tx) => {
        // 재발급은 이전 링크를 죽인다. 두 링크가 동시에 살아 있으면 첫 것이 어디로 갔는지
        // 아무도 모른다.
        await tx
          .update(invitations)
          .set({ expiresAt: new Date() })
          .where(
            and(
              eq(invitations.email, email),
              eq(invitations.orgId, input.orgId),
              isNull(invitations.usedAt),
            ),
          )
        await tx.insert(invitations).values({
          id,
          email,
          orgId: input.orgId,
          orgRole: input.orgRole,
          // 서비스 역할은 조직 관리자가 정하지 않는다 — 조직 초대로 admin이 생기면 안 된다.
          userRole: 'user',
          tokenHash: hash,
          expiresAt,
          createdBy: ctx.user.id,
        })
      })
      // 평문은 여기서만 나간다. 이후 조회할 방법은 없다 — 잃으면 재발급이다.
      // 만료 시각도 함께 준다 — 링크를 전달하는 사람이 "언제까지 유효한지"를 말할 수 있어야
      // 하고, 관리자 초대(`admin.users.invite`)·재설정이 이미 주므로 같은 7일 성질을 화면 두
      // 곳이 다르게 말하지 않게 한다.
      return { id, token: plain, expiresAt }
    }),

  listForOrg: authedProcedure
    .input(z.object({ orgId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      await requireOrgManager(ctx.loginDb, input.orgId, ctx.user.id)
      // tokenHash는 select에 넣지 않는다 — 해시도 목록으로 나갈 이유가 없다.
      return ctx.loginDb
        .select({
          id: invitations.id,
          email: invitations.email,
          orgRole: invitations.orgRole,
          expiresAt: invitations.expiresAt,
          usedAt: invitations.usedAt,
          createdAt: invitations.createdAt,
        })
        .from(invitations)
        .where(eq(invitations.orgId, input.orgId))
        .orderBy(invitations.createdAt)
    }),

  revoke: authedProcedure
    .input(z.object({ orgId: z.string().uuid(), id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await requireOrgManager(ctx.loginDb, input.orgId, ctx.user.id)
      // 조건부 UPDATE다 — 이미 사용된 초대를 되살리거나 덮어쓰지 않고,
      // 다른 조직의 초대도 건드리지 못한다.
      const revoked = await ctx.loginDb
        .update(invitations)
        .set({ expiresAt: new Date() })
        .where(
          and(
            eq(invitations.id, input.id),
            eq(invitations.orgId, input.orgId),
            isNull(invitations.usedAt),
          ),
        )
        .returning({ id: invitations.id })
      if (revoked.length === 0) {
        throw new TRPCError({ code: 'CONFLICT', message: '이미 사용했거나 없는 초대입니다' })
      }
      return { ok: true as const }
    }),

  /**
   * 공개(세션 불필요). 유효한 토큰이 유일한 자격이고, 토큰은 해시로만 조회되어 열거할 수 없다.
   * query가 아니라 mutation인 것은 의도다 — 이 저장소의 tRPC query는 input을 GET URL의
   * 쿼리스트링에 싣는다. 그러면 토큰이 역방향 프록시·접근 로그에 평문으로 남는다.
   */
  peek: publicProcedure.input(z.object({ token: z.string() })).mutation(async ({ ctx, input }) => {
    const inv = await limitLinks(ctx, () => findLiveInvitation(ctx.loginDb, input.token))
    const org =
      inv.orgId === null
        ? undefined
        : (
            await ctx.loginDb
              .select({ name: organizations.name })
              .from(organizations)
              .where(eq(organizations.id, inv.orgId))
          )[0]
    // userRole은 내보내지 않는다 — 수락자가 알 이유가 없고 화면에도 쓰지 않는다.
    return {
      email: inv.email,
      orgName: org?.name ?? null,
      orgRole: inv.orgRole,
      // 가입한 뒤 첫 로그인에서 2단계 인증을 등록해야 하는지. 화면이 미리 알린다.
      secondFactor: await ctx.logins.requiresSecondFactor(),
    }
  }),

  /**
   * 공개(세션 불필요). 계정·개인조직·조직합류·초대소비가 **한 트랜잭션**이다 —
   * 중간에 끊기면 계정은 생겼는데 조직에 못 들어간 상태가 되고, 초대가 소비됐다면 복구 경로가 없다.
   */
  accept: publicProcedure
    .input(
      z.object({
        token: z.string(),
        name: z.string().min(1),
        // 길이와 흔한 비밀번호는 `logins.createAccount` 가 본다.
        password: z.string(),
      }),
    )
    .mutation(({ ctx, input }) =>
      limitLinks(ctx, () =>
        inLoginTransaction(ctx.pool, async (tx, client) => {
          const inv = await findLiveInvitation(tx, input.token)
          // 초대를 만든 뒤 수락 전에 그 이메일이 가입할 수 있다. 그때 초대는 소비되지 않고 남는다.
          const existing = (
            await tx.select({ id: users.id }).from(users).where(eq(users.email, inv.email))
          )[0]
          if (existing) {
            throw new LinkDeadError({
              code: 'CONFLICT',
              message: '이미 계정이 있는 이메일입니다',
              reissuable: false,
            })
          }
          // 서비스 역할은 초대 행이 정한다 — 입력으로 올릴 수 없다.
          // 위 재검사와 users INSERT 사이에 같은 이메일이 가입할 수 있다. 최종 판정은 유니크
          // 제약이 하고, 그 예외는 500이 아니라 재검사와 같은 CONFLICT여야 한다.
          const person = { email: inv.email, name: input.name, role: inv.userRole }
          let userId: string
          try {
            const made = await ctx.logins.createAccount(client, {
              ...person,
              password: input.password,
              // 조직과 멤버는 이 앱의 표만 정한다.
              organizations: [],
            })
            await insertUser(client, { ...person, id: made.id, hash: made.passwordHash! })
            userId = made.id
          } catch (err) {
            const problem = err instanceof HttpProblem ? err : undefined
            // 이메일은 초대를 만들 때 봤고 이름에는 규칙이 없다. 남는 것은 비밀번호다.
            if (problem?.status === 400) {
              throw new ReasonError({
                code: 'BAD_REQUEST',
                reason: 'password_rejected',
                message: problem.errors?.[0]?.userMessage ?? '다른 비밀번호를 입력하세요.',
              })
            }
            if (isUniqueViolation(err) || problem?.reason === 'email_taken') {
              throw new LinkDeadError({
                code: 'CONFLICT',
                message: '이미 계정이 있는 이메일입니다',
                reissuable: false,
              })
            }
            throw err
          }
          if (inv.orgId !== null) {
            await tx.insert(members).values({
              id: uuidv7(),
              orgId: inv.orgId,
              userId,
              // orgId가 있으면 orgRole도 함께 저장된다(create가 둘을 같이 쓴다).
              // 그래도 비어 있다면 가장 낮은 권한으로 떨어뜨린다.
              role: inv.orgRole ?? 'member',
            })
          }
          const used = await tx
            .update(invitations)
            .set({ usedAt: new Date() })
            .where(and(eq(invitations.id, inv.id), isNull(invitations.usedAt)))
            .returning({ id: invitations.id })
          // 같은 토큰으로 동시에 들어온 두 요청 중 하나만 소비한다.
          if (used.length === 0) {
            // 이긴 요청이 같은 트랜잭션에서 계정을 만들었다 — 그 이메일로 새 초대는 만들 수 없다.
            throw new LinkDeadError({
              code: 'BAD_REQUEST',
              message: '이미 사용한 링크입니다',
              reason: 'link_used',
              reissuable: false,
            })
          }
          return { ok: true as const, email: inv.email }
        }),
      ),
    ),
})
