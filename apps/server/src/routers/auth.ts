import { TRPCError } from '@trpc/server'
import { toAuthRequest } from '@sillplate/auth/fastify'
import { and, eq, isNull } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { z } from 'zod'
import type { RunMode } from '@erdd/core'
import { accountLabel } from '../accounts/no-email.js'
import { accessTokens } from '../db/schema.js'
import { generateToken, hashToken } from '../auth/token.js'
import type { SessionUser } from '../context.js'
import { apiProcedure, authedProcedure, publicProcedure, router } from '../trpc.js'

/** 배포하기 전에 열어 둔 화면이 부르는 옛 이름. 지금은 `/api/auth/*` 다. 옛 쿠키를 그만 받는 버전에서 함께 지운다. */
const outdated = publicProcedure.input(z.unknown()).mutation(() => {
  throw new TRPCError({
    code: 'PRECONDITION_FAILED',
    message: '서버가 업데이트되었습니다. 새로고침한 뒤 다시 시도하세요.',
  })
})

export const authRouter = router({
  login: outdated,
  changePassword: outdated,

  // 옛 화면의 로그아웃은 실제로 로그아웃시킨다. 안내만 하면 공용 컴퓨터에 로그인이 남는다.
  logout: publicProcedure.mutation(async ({ ctx }) => {
    const route = ctx.logins.routes.find((r) => r.path === '/api/auth/sign-out')!
    const { cookies } = await route.handle(toAuthRequest(ctx.req))
    for (const cookie of cookies) ctx.res.header('set-cookie', cookie)
    return { ok: true as const }
  }),

  // mode 는 클라이언트가 "지금 붙어 있는 것이 운영 서버인가 로컬 서버인가"를 판정하는 값이다.
  // 운영 서버는 언제나 'server'다 — 로컬 서버(packages/cli/src/local)가 'local'을 돌려준다.
  // ⚠️ 반환 타입을 RunMode 로 명시해야 한다 — 명시하지 않으면 tRPC 의 출력 타입 추론이 리터럴
  // "server"로 좁혀, 로컬 라우터가 내는 'local'과 서로를 만족하지 못해 계약 잠금 테스트
  // (`packages/cli/src/local/router.test.ts`)가 깨진다.
  me: apiProcedure.query(({ ctx }): SessionUser & { mode: RunMode } => ({
    ...ctx.user,
    email: accountLabel(ctx.user.email),
    mode: 'server',
  })),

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
