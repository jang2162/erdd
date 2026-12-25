import { randomBytes } from 'node:crypto'
import { TRPCError } from '@trpc/server'
import { and, eq, isNull, ne } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { z } from 'zod'
import type { RunMode } from '@erdd/core'
import { accessTokens, passwordResetTokens, sessions, users } from '../db/schema.js'
import { hashPassword, verifyPassword } from '../auth/password.js'
import { sessionIdOf } from '../auth/session.js'
import { generateToken, hashToken } from '../auth/token.js'
import { normalizeEmail } from '../services/accounts.js'
import { LinkDeadError, assertLive } from '../services/one-time-token.js'
import type { SessionUser } from '../context.js'
import type { DbOrTx } from '../db/client.js'
import { limitLinks, limitPassword } from '../services/attempts.js'
import { apiProcedure, authedProcedure, publicProcedure, router } from '../trpc.js'

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000

// 계정 미존재/비활성 시에도 항상 scrypt 검증을 수행해 타이밍으로 계정 존재 여부가
// 누출되지 않도록 한다(top-level await, ESM에서 허용).
const DUMMY_HASH = await hashPassword('erdd-timing-dummy')

/** 없는 토큰과 기한이 지난 토큰을 같은 문구로 거절한다 — 갈리면 그 링크가 있는지를 물을 수 있다. */
async function findLiveReset(db: DbOrTx, token: string) {
  const row = (
    await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, hashToken(token)))
  )[0]
  if (!row)
    throw new LinkDeadError({
      code: 'BAD_REQUEST',
      message: '만료되었거나 유효하지 않은 링크입니다',
      reason: 'link_expired',
    })
  assertLive(row, 'reset')
  return row
}

export const authRouter = router({
  login: publicProcedure
    .input(z.object({ email: z.string(), password: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const email = normalizeEmail(input.email)
      let user: typeof users.$inferSelect | undefined
      const ok = await limitPassword(ctx, email, '로그인하지 못했습니다.', async () => {
        user = (await ctx.loginDb.select().from(users).where(eq(users.email, email)))[0]
        const valid = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH)
        return user !== undefined && user.isActive && valid
      })
      if (!ok || user === undefined) {
        throw new TRPCError({
          code: 'UNAUTHORIZED',
          message: '이메일 또는 비밀번호가 올바르지 않습니다',
        })
      }
      const token = randomBytes(32).toString('base64url')
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS)
      await ctx.loginDb
        .insert(sessions)
        .values({ id: sessionIdOf(token), userId: user.id, expiresAt })
      ctx.res.setCookie(ctx.sessionCookie, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        expires: expiresAt,
        secure: ctx.secureCookies,
      })
      return { id: user.id, email: user.email, name: user.name, role: user.role }
    }),

  logout: publicProcedure.mutation(async ({ ctx }) => {
    const token = ctx.req.cookies[ctx.sessionCookie]
    if (token) {
      const [gone] = await ctx.loginDb
        .delete(sessions)
        .where(eq(sessions.id, sessionIdOf(token)))
        .returning({ userId: sessions.userId })
      if (gone) await ctx.hub.recheckUser(gone.userId)
    }
    ctx.res.clearCookie(ctx.sessionCookie, { path: '/' })
    return { ok: true as const }
  }),

  // mode 는 클라이언트가 "지금 붙어 있는 것이 운영 서버인가 로컬 서버인가"를 판정하는 값이다.
  // 운영 서버는 언제나 'server'다 — 로컬 서버(packages/cli/src/local)가 'local'을 돌려준다.
  // ⚠️ 반환 타입을 RunMode 로 명시해야 한다 — 명시하지 않으면 tRPC 의 출력 타입 추론이 리터럴
  // "server"로 좁혀, 로컬 라우터가 내는 'local'과 서로를 만족하지 못해 계약 잠금 테스트
  // (`packages/cli/src/local/router.test.ts`)가 깨진다.
  me: apiProcedure.query(({ ctx }): SessionUser & { mode: RunMode } => ({
    ...ctx.user,
    mode: 'server',
  })),

  changePassword: authedProcedure
    .input(z.object({ currentPassword: z.string(), newPassword: z.string().min(8) }))
    .mutation(async ({ ctx, input }) => {
      const user = (await ctx.loginDb.select().from(users).where(eq(users.id, ctx.user.id)))[0]
      const ok = await limitPassword(
        ctx,
        ctx.user.email,
        '비밀번호를 변경하지 못했습니다.',
        async () =>
          user !== undefined && (await verifyPassword(input.currentPassword, user.passwordHash)),
      )
      if (!user || !ok) {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: '현재 비밀번호가 올바르지 않습니다' })
      }
      const passwordHash = await hashPassword(input.newPassword)
      const token = ctx.req.cookies[ctx.sessionCookie]
      // 한 트랜잭션이다 — 비밀번호만 바뀌고 다른 기기의 세션이 남으면 바꾼 뜻이 없다.
      await ctx.loginDb.transaction(async (tx) => {
        await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id))
        if (token) {
          await tx
            .delete(sessions)
            .where(and(eq(sessions.userId, user.id), ne(sessions.id, sessionIdOf(token))))
        }
      })
      await ctx.hub.recheckUser(user.id)
      return { ok: true as const }
    }),

  /**
   * 공개(세션 불필요). 재설정 링크가 살아 있는지만 답한다 — 비밀번호를 다 적은 뒤에야 만료를 알게 하지 않으려는 것이다.
   * **누구의 링크인지는 돌려주지 않는다.** 초대와 달리 화면이 쓸 곳이 없고, 링크를 주운 사람에게 이메일을 알려 주게 된다.
   * 없는 것과 만료된 것에 같은 답을 준다. mutation 인 까닭은 `invitation.peek` 과 같다 — 토큰이 주소에 실리지 않게.
   */
  peekReset: publicProcedure
    .input(z.object({ token: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await limitLinks(ctx, () => findLiveReset(ctx.loginDb, input.token))
      return { ok: true as const }
    }),

  /**
   * 공개(세션 불필요). 유효한 토큰이 유일한 자격이고, 토큰은 해시로만 조회되어 열거할 수 없다.
   * 비밀번호 교체 · 토큰 소비 · **그 사용자의 세션 전부 삭제**가 한 트랜잭션이다 —
   * 비밀번호만 바뀌고 세션이 남으면 링크를 주운 사람의 로그인 상태가 그대로 살아 있다.
   *
   * scrypt는 트랜잭션을 열기 **전에** 돌린다. 수십~수백 ms 동안 커넥션을 잡고 있지 않기 위해서다.
   * 그 앞에서 링크가 살아 있는지 먼저 본다 — 세션 없이 닿는 곳이라 아무 토큰으로나 scrypt 를 돌리게 두지 않는다.
   */
  resetPassword: publicProcedure
    .input(z.object({ token: z.string(), newPassword: z.string().min(8) }))
    .mutation(async ({ ctx, input }) => {
      await limitLinks(ctx, () => findLiveReset(ctx.loginDb, input.token))
      const passwordHash = await hashPassword(input.newPassword)
      const userId = await ctx.loginDb.transaction(async (tx) => {
        const row = await findLiveReset(tx, input.token)
        await tx.update(users).set({ passwordHash }).where(eq(users.id, row.userId))
        const used = await tx
          .update(passwordResetTokens)
          .set({ usedAt: new Date() })
          .where(and(eq(passwordResetTokens.id, row.id), isNull(passwordResetTokens.usedAt)))
          .returning({ id: passwordResetTokens.id })
        // 같은 토큰으로 동시에 들어온 두 요청 중 하나만 소비한다.
        if (used.length === 0) {
          throw new LinkDeadError({
            code: 'BAD_REQUEST',
            message: '이미 사용한 링크입니다',
            reason: 'link_used',
          })
        }
        await tx.delete(sessions).where(eq(sessions.userId, row.userId))
        return row.userId
      })
      await ctx.hub.recheckUser(userId)
      return { ok: true as const }
    }),

  tokens: router({
    list: authedProcedure.query(async ({ ctx }) =>
      ctx.loginDb
        .select({
          id: accessTokens.id,
          name: accessTokens.name,
          createdAt: accessTokens.createdAt,
          lastUsedAt: accessTokens.lastUsedAt,
        })
        .from(accessTokens)
        .where(and(eq(accessTokens.userId, ctx.user.id), isNull(accessTokens.revokedAt)))
        .orderBy(accessTokens.createdAt),
    ),

    create: authedProcedure
      .input(z.object({ name: z.string().min(1).max(50) }))
      .mutation(async ({ ctx, input }) => {
        const plain = generateToken()
        await ctx.loginDb.insert(accessTokens).values({
          id: uuidv7(),
          userId: ctx.user.id,
          name: input.name,
          tokenHash: hashToken(plain),
        })
        // 평문은 여기서만 나간다. 이후 조회할 방법은 없다.
        return { token: plain }
      }),

    revoke: authedProcedure
      .input(z.object({ id: z.string().uuid() }))
      .mutation(async ({ ctx, input }) => {
        await ctx.loginDb
          .update(accessTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(accessTokens.id, input.id), eq(accessTokens.userId, ctx.user.id)))
        return { ok: true as const }
      }),
  }),
})
