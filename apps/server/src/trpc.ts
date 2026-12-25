import { initTRPC, TRPCError } from '@trpc/server'
import type { Context } from './context.js'
import { inputMessage, toProblem } from './errors.js'
import { internalErrorMessage } from './log.js'
import { tenantsFor } from './system.js'
import { LinkDeadError } from './services/one-time-token.js'

/**
 * 오류 응답에 `linkDead`를 **항상** 싣는다 — 일회용 링크 화면(초대 수락·비밀번호 재설정)이
 * "폼을 지워도 되는가"를 판정하는 값이다(auth-links.md 「링크 화면의 오류 판정」).
 *
 * 코드로는 갈릴 수 없다: zod 입력 검증 실패도 `BAD_REQUEST`이고(같은 토큰으로 다시 부르면
 * 200이다 — 링크는 살아 있다) 그것까지 종료성으로 보면 살아 있는 링크가 죽은 것으로 표시된다.
 * 그래서 `LinkDeadError`로 던진 것만 `true`다.
 *
 * `linkReissuable`은 그 다음 갈래다 — **죽은 링크를 다시 받을 수 있는가.** 소비된 초대와 만료된
 * 초대는 코드가 같아(`BAD_REQUEST`) 여기서 갈리지 않으면 화면이 message 문자열을 읽어야 한다.
 * 기본이 `true`인 것이 의도다(`LinkDeadError.reissuable` 주석 참조) — 표식은 "다시 받을 수 없다"는
 * 더 센 주장 쪽에만 단다.
 *
 * **필드를 조건부로 넣지 않고 항상 넣는 것이 의도다.** 없을 수도 있는 필드면 화면이 `undefined`를
 * 만나 "모르겠다"를 스스로 해석해야 하고, 클라이언트 타입도 optional로 흐려진다.
 *
 * **예상하지 못한 오류(`INTERNAL_SERVER_ERROR`)는 문구를 바꿔 내보낸다.** tRPC 는 던져진 오류의 message 를 그대로 싣는데
 * 거기에는 SQL 과 매개변수가 들어 있다. 내용은 `server.ts` 의 `onError` 가 로그에 남기고, 답에는 그 줄을 찾을 번호만 준다.
 * `ctx` 가 없는 것은 컨텍스트를 만들다 던진 경우다 — 번호는 응답 헤더 `x-request-id` 에 있다.
 */
const t = initTRPC.context<Context>().create({
  errorFormatter: ({ shape, error, ctx }) => {
    const internal = error.code === 'INTERNAL_SERVER_ERROR'
    const requestId = ctx?.req.id ?? null
    const { stack, ...data } = shape.data
    return {
      ...shape,
      message: internal
        ? internalErrorMessage(requestId ?? '-')
        : (inputMessage(error) ?? shape.message),
      data: {
        ...data,
        ...(internal || stack === undefined ? {} : { stack }),
        requestId,
        problem: toProblem(error, requestId),
        linkDead: error instanceof LinkDeadError,
        linkReissuable: error instanceof LinkDeadError ? error.reissuable : true,
      },
    }
  },
})

export const router = t.router
export const publicProcedure = t.procedure

/**
 * 세션 또는 토큰. CLI가 쓰는 프로시저만 이것을 쓴다.
 * 새 프로시저의 기본은 authedProcedure(세션 전용)여야 한다 — fail-closed.
 */
export const apiProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: 'UNAUTHORIZED', message: '로그인이 필요합니다' })
  const tenants = tenantsFor(ctx.tenancy, ctx.loginDb, ctx.user.id)
  return next({ ctx: { ...ctx, user: ctx.user, tenants } })
})

/**
 * 세션 전용. 액세스 토큰으로는 호출할 수 없다 — 유출된 토큰 하나가 계정 관리·
 * 비밀번호 변경까지 장악하는 것을 막는다.
 */
export const authedProcedure = apiProcedure.use(({ ctx, next }) => {
  if (ctx.authKind !== 'session') {
    throw new TRPCError({
      code: 'UNAUTHORIZED',
      message: '이 작업은 액세스 토큰으로 할 수 없습니다',
    })
  }
  return next()
})

export const adminProcedure = authedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== 'admin')
    throw new TRPCError({ code: 'FORBIDDEN', message: '서비스 관리자 권한이 필요합니다' })
  return next()
})
