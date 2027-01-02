import { TRPCError } from '@trpc/server'
import { and, eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { z } from 'zod'
import { accountLabel } from '../accounts/no-email.js'
import { members, organizations, users } from '../db/schema.js'
import { getOrgMember, requireOrgManager } from '../services/perm.js'
import { normalizeEmail } from '../services/accounts.js'
import { apiProcedure, authedProcedure, router } from '../trpc.js'

async function countOwners(db: Parameters<typeof getOrgMember>[0], orgId: string) {
  const rows = await db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.orgId, orgId), eq(members.role, 'owner')))
  return rows.length
}

export const orgRouter = router({
  create: authedProcedure.input(z.object({ name: z.string().min(1) })).mutation(({ ctx, input }) =>
    ctx.loginDb.transaction(async (tx) => {
      const org = (
        await tx
          .insert(organizations)
          .values({ id: uuidv7(), name: input.name, kind: 'team' })
          .returning()
      )[0]!
      await tx
        .insert(members)
        .values({ id: uuidv7(), orgId: org.id, userId: ctx.user.id, role: 'owner' })
      return org
    }),
  ),

  list: apiProcedure.query(({ ctx }) =>
    ctx.loginDb
      .select({
        id: organizations.id,
        name: organizations.name,
        kind: organizations.kind,
        role: members.role,
      })
      .from(members)
      .innerJoin(organizations, eq(members.orgId, organizations.id))
      .where(eq(members.userId, ctx.user.id))
      .orderBy(organizations.createdAt),
  ),

  members: router({
    list: authedProcedure
      .input(z.object({ orgId: z.string().uuid() }))
      .query(async ({ ctx, input }) => {
        const me = await getOrgMember(ctx.loginDb, input.orgId, ctx.user.id)
        if (!me) throw new TRPCError({ code: 'FORBIDDEN', message: '조직 멤버가 아닙니다' })
        const rows = await ctx.loginDb
          .select({
            id: members.id,
            role: members.role,
            userId: users.id,
            email: users.email,
            name: users.name,
          })
          .from(members)
          .innerJoin(users, eq(members.userId, users.id))
          .where(eq(members.orgId, input.orgId))
          .orderBy(members.createdAt)
        return rows.map((r) => ({ ...r, email: accountLabel(r.email) }))
      }),

    add: authedProcedure
      .input(
        z.object({
          orgId: z.string().uuid(),
          /** 이메일이나 사용자 이름. 이메일이 없는 계정(첫 관리자)도 넣을 수 있어야 한다. */
          email: z.string().min(1),
          role: z.enum(['admin', 'member']),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        await requireOrgManager(ctx.loginDb, input.orgId, ctx.user.id)
        const org = (
          await ctx.loginDb.select().from(organizations).where(eq(organizations.id, input.orgId))
        )[0]
        if (!org) throw new TRPCError({ code: 'NOT_FOUND', message: '조직을 찾을 수 없습니다' })
        if (org.kind === 'personal') {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: '개인 조직에는 멤버를 추가할 수 없습니다',
          })
        }
        const userId = await ctx.logins.findActive(normalizeEmail(input.email))
        if (!userId)
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: '계정을 찾을 수 없습니다. 초대 링크를 보내세요.',
          })
        const existing = await getOrgMember(ctx.loginDb, input.orgId, userId)
        if (existing) throw new TRPCError({ code: 'CONFLICT', message: '이미 조직 멤버입니다' })
        const created = (
          await ctx.loginDb
            .insert(members)
            .values({ id: uuidv7(), orgId: input.orgId, userId, role: input.role })
            .returning()
        )[0]!
        return created
      }),

    setRole: authedProcedure
      .input(
        z.object({
          orgId: z.string().uuid(),
          memberId: z.string().uuid(),
          role: z.enum(['owner', 'admin', 'member']),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const me = await requireOrgManager(ctx.loginDb, input.orgId, ctx.user.id)
        const target = (
          await ctx.loginDb
            .select()
            .from(members)
            .where(and(eq(members.id, input.memberId), eq(members.orgId, input.orgId)))
        )[0]
        if (!target) throw new TRPCError({ code: 'NOT_FOUND', message: '멤버를 찾을 수 없습니다' })
        if ((target.role === 'owner' || input.role === 'owner') && me.role !== 'owner') {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: '소유자의 역할은 소유자만 변경할 수 있습니다',
          })
        }
        if (
          target.role === 'owner' &&
          input.role !== 'owner' &&
          (await countOwners(ctx.loginDb, input.orgId)) <= 1
        ) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: '마지막 소유자의 역할은 변경할 수 없습니다',
          })
        }
        await ctx.loginDb.update(members).set({ role: input.role }).where(eq(members.id, target.id))
        await ctx.hub.recheckUser(target.userId)
        return { ok: true as const }
      }),

    remove: authedProcedure
      .input(z.object({ orgId: z.string().uuid(), memberId: z.string().uuid() }))
      .mutation(async ({ ctx, input }) => {
        const me = await requireOrgManager(ctx.loginDb, input.orgId, ctx.user.id)
        const target = (
          await ctx.loginDb
            .select()
            .from(members)
            .where(and(eq(members.id, input.memberId), eq(members.orgId, input.orgId)))
        )[0]
        if (!target) throw new TRPCError({ code: 'NOT_FOUND', message: '멤버를 찾을 수 없습니다' })
        if (target.role === 'owner') {
          if (me.role !== 'owner') {
            throw new TRPCError({
              code: 'FORBIDDEN',
              message: '소유자는 소유자만 내보낼 수 있습니다',
            })
          }
          if ((await countOwners(ctx.loginDb, input.orgId)) <= 1) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: '마지막 소유자는 내보낼 수 없습니다',
            })
          }
        }
        await ctx.loginDb.delete(members).where(eq(members.id, target.id))
        await ctx.hub.recheckUser(target.userId)
        return { ok: true as const }
      }),
  }),
})
