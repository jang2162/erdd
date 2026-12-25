import { TRPCError } from '@trpc/server'
import { ReasonError } from '../errors.js'
import { z } from 'zod'
import { MAX_OPS_PER_MUTATION, OpApplyError, OpParseError, parseOps, type Op } from '@erdd/core'
import { currentSeq } from '../services/mutation.js'
import { mutateAndPublish } from '../services/mutate-publish.js'
import { loadProjectModel } from '../services/model-store.js'
import { requireProjectAccess } from '../services/perm.js'
import { apiProcedure, authedProcedure, router } from '../trpc.js'

export const modelRouter = router({
  get: apiProcedure
    .input(z.object({ projectId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const tenant = await ctx.tenants.forProject(input.projectId)
      return tenant.snapshot(async (tx) => {
        await requireProjectAccess(tx, input.projectId, ctx.user.id, 'view')
        return {
          model: await loadProjectModel(tx, input.projectId),
          seq: await currentSeq(tx, input.projectId),
        }
      })
    }),

  mutate: authedProcedure
    .input(
      z.object({
        projectId: z.string().uuid(),
        ops: z.array(z.unknown()).min(1).max(MAX_OPS_PER_MUTATION),
        summary: z.string().min(1).max(200).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const tenant = await ctx.tenants.forProject(input.projectId)
      await tenant.run((tx) => requireProjectAccess(tx, input.projectId, ctx.user.id, 'edit'))
      let ops: Op[]
      try {
        ops = parseOps(input.ops)
      } catch (err) {
        if (err instanceof OpParseError)
          throw new TRPCError({ code: 'BAD_REQUEST', message: err.message })
        throw err
      }
      try {
        return await mutateAndPublish(tenant, ctx.hub, {
          projectId: input.projectId,
          actorUserId: ctx.user.id,
          actorName: ctx.user.name,
          source: 'web',
          deriveOps: () => ops,
          summary: input.summary,
        })
      } catch (err) {
        if (err instanceof OpApplyError)
          throw new TRPCError({ code: 'BAD_REQUEST', message: err.message })
        throw err
      }
    }),

  /**
   * CLI push 전용. model.mutate와 달리 토큰으로 호출할 수 있고(apiProcedure) expectedSeq가
   * 필수다 — CLI가 병합을 계산한 시점과 반영 시점 사이에 남이 커밋했으면 락 안에서 거부한다.
   */
  push: apiProcedure
    .input(
      z.object({
        projectId: z.string().uuid(),
        expectedSeq: z.number().int().min(0),
        ops: z.array(z.unknown()).min(1).max(MAX_OPS_PER_MUTATION),
        summary: z.string().min(1).max(200).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const tenant = await ctx.tenants.forProject(input.projectId)
      await tenant.run((tx) => requireProjectAccess(tx, input.projectId, ctx.user.id, 'edit'))
      let ops: Op[]
      try {
        ops = parseOps(input.ops)
      } catch (err) {
        if (err instanceof OpParseError)
          throw new TRPCError({ code: 'BAD_REQUEST', message: err.message })
        throw err
      }
      try {
        return await mutateAndPublish(tenant, ctx.hub, {
          projectId: input.projectId,
          actorUserId: ctx.user.id,
          actorName: ctx.user.name,
          source: 'cli',
          deriveOps: (_model, seq) => {
            if (seq !== input.expectedSeq) {
              throw new ReasonError({
                code: 'CONFLICT',
                reason: 'revision_changed',
                message: `서버가 앞서 있습니다 (기대 ${input.expectedSeq}, 현재 ${seq})`,
              })
            }
            return ops
          },
          summary: input.summary,
        })
      } catch (err) {
        if (err instanceof OpApplyError)
          throw new TRPCError({ code: 'BAD_REQUEST', message: err.message })
        throw err
      }
    }),
})
