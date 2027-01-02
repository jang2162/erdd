import { TRPCError } from '@trpc/server'
import { and, eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { z } from 'zod'
import { accountLabel } from '../accounts/no-email.js'
import {
  DEFAULT_NAMING_RULES,
  DEFAULT_TABLE_OPTIONS,
  DIALECTS,
  NamingRulesSchema,
  NamingRulesStrictSchema,
  TableOptionsSchema,
  TableOptionsStrictSchema,
} from '@erdd/core'
import { members, projectMembers, projects, users } from '../db/schema.js'
import { requireProjectAccess } from '../services/perm.js'
import { apiProcedure, authedProcedure, router } from '../trpc.js'

const dialectSchema = z.array(z.enum(DIALECTS)).min(1)

export const projectRouter = router({
  // CLI(erdd init --create)가 토큰으로 부른다 — guides/cli.md 「액세스 토큰 인증」.
  create: apiProcedure
    .input(
      z.object({
        orgId: z.string().uuid(),
        name: z.string().min(1),
        description: z.string().default(''),
        dialects: dialectSchema,
        // CLI(init --create)가 로컬 config 의 규칙을 한 호출로 싣는다 — 생성 후 update 를 따로 부르면
        // 반쯤 만들어진 프로젝트가 남을 수 있다. update 와 같은 이유로 strict 다.
        namingRules: NamingRulesStrictSchema.optional(),
        tableOptions: TableOptionsStrictSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const message = '프로젝트 생성 권한이 없습니다'
      const tenant = await ctx.tenants.forOrg(input.orgId, message)
      const { member } = tenant
      if (member.role !== 'owner' && member.role !== 'admin') {
        throw new TRPCError({ code: 'FORBIDDEN', message })
      }
      return tenant.run(async (tx) => {
        const project = (
          await tx
            .insert(projects)
            .values({
              id: uuidv7(),
              orgId: input.orgId,
              name: input.name,
              description: input.description,
              dialects: input.dialects,
              ...(input.namingRules ? { namingRules: input.namingRules } : {}),
              ...(input.tableOptions ? { tableOptions: input.tableOptions } : {}),
            })
            .returning()
        )[0]!
        await tx.insert(projectMembers).values({
          id: uuidv7(),
          orgId: project.orgId,
          projectId: project.id,
          memberId: member.id,
          role: 'admin',
        })
        return project
      })
    }),

  list: apiProcedure.input(z.object({ orgId: z.string().uuid() })).query(async ({ ctx, input }) => {
    const tenant = await ctx.tenants.forOrg(input.orgId, '조직 멤버가 아닙니다')
    const { member } = tenant
    if (member.role === 'owner' || member.role === 'admin') {
      return tenant.run((tx) =>
        tx
          .select()
          .from(projects)
          .where(eq(projects.orgId, input.orgId))
          .orderBy(projects.createdAt),
      )
    }
    return tenant.run((tx) =>
      tx
        .select({
          id: projects.id,
          orgId: projects.orgId,
          name: projects.name,
          description: projects.description,
          dialects: projects.dialects,
          createdAt: projects.createdAt,
        })
        .from(projectMembers)
        .innerJoin(projects, eq(projectMembers.projectId, projects.id))
        .where(and(eq(projectMembers.memberId, member.id), eq(projects.orgId, input.orgId)))
        .orderBy(projects.createdAt),
    )
  }),

  get: apiProcedure
    .input(z.object({ projectId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const tenant = await ctx.tenants.forProject(input.projectId)
      const access = await tenant.run((tx) =>
        requireProjectAccess(tx, input.projectId, ctx.user.id, 'view'),
      )
      return {
        ...access.project,
        // ⚠️ DB jsonb 를 스키마로 파싱해야 키가 없는 기존 행에 기본값이 주입된다.
        // 파싱 없이 넘기면 logicalSeparator 가 undefined 인 채로 클라이언트에 도착한다.
        namingRules: NamingRulesSchema.parse(access.project.namingRules ?? DEFAULT_NAMING_RULES),
        // 같은 이유로 테이블 옵션도 읽기 스키마로 파싱한다 — 키가 넷이라 옛 행에서 일부만
        // 있을 수 있고, 파싱 없이 넘기면 화면이 undefined 를 만난다.
        tableOptions: TableOptionsSchema.parse(
          access.project.tableOptions ?? DEFAULT_TABLE_OPTIONS,
        ),
        myRole: access.projectRole ?? null,
        myOrgRole: access.orgRole ?? null,
        // 판정은 서버가 한다. 클라가 역할 조합식을 재현하면 perm.ts가 바뀔 때 조용히 어긋난다.
        canEdit: access.canEdit,
        canManage: access.canManage,
      }
    }),

  update: authedProcedure
    .input(
      z.object({
        projectId: z.string().uuid(),
        name: z.string().min(1).optional(),
        description: z.string().optional(),
        dialects: dialectSchema.optional(),
        // ⚠️ 쓰기에는 **strict** 를 쓴다 — 읽기용 스키마의 기본값이 걸리면 키 누락이 곧
        // 「기본값으로 되쓰기」가 되어 꺼 둔 구분자가 조용히 켜진다.
        namingRules: NamingRulesStrictSchema.optional(),
        // ⚠️ 여기도 **strict** 다 — 읽기용 스키마를 걸면 `{mysql:'…'}` 만 보낸 화면이 나머지 세
        // 방언의 값을 조용히 지운다. 키가 넷이라 함정이 `namingRules` 보다 크다.
        tableOptions: TableOptionsStrictSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { projectId, ...patch } = input
      const tenant = await ctx.tenants.forProject(projectId)
      await tenant.run(async (tx) => {
        await requireProjectAccess(tx, projectId, ctx.user.id, 'manage')
        if (Object.keys(patch).length === 0) return
        await tx.update(projects).set(patch).where(eq(projects.id, projectId))
      })
      return { ok: true as const }
    }),

  delete: authedProcedure
    .input(z.object({ projectId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const tenant = await ctx.tenants.forProject(input.projectId)
      await tenant.run(async (tx) => {
        await requireProjectAccess(tx, input.projectId, ctx.user.id, 'manage')
        await tx.delete(projects).where(eq(projects.id, input.projectId))
      })
      await ctx.hub.recheckChannel({ orgId: tenant.orgId, projectId: input.projectId })
      return { ok: true as const }
    }),

  members: router({
    list: authedProcedure
      .input(z.object({ projectId: z.string().uuid() }))
      .query(async ({ ctx, input }) => {
        const tenant = await ctx.tenants.forProject(input.projectId)
        return tenant.run(async (tx) => {
          await requireProjectAccess(tx, input.projectId, ctx.user.id, 'view')
          const rows = await tx
            .select({
              id: projectMembers.id,
              role: projectMembers.role,
              memberId: members.id,
              email: users.email,
              name: users.name,
            })
            .from(projectMembers)
            .innerJoin(members, eq(projectMembers.memberId, members.id))
            .innerJoin(users, eq(members.userId, users.id))
            .where(eq(projectMembers.projectId, input.projectId))
            .orderBy(projectMembers.createdAt)
          return rows.map((r) => ({ ...r, email: accountLabel(r.email) }))
        })
      }),

    add: authedProcedure
      .input(
        z.object({
          projectId: z.string().uuid(),
          memberId: z.string().uuid(),
          role: z.enum(['admin', 'editor', 'viewer']),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const tenant = await ctx.tenants.forProject(input.projectId)
        return tenant.run(async (tx) => {
          await requireProjectAccess(tx, input.projectId, ctx.user.id, 'manage')
          const orgMember = (
            await tx
              .select({ id: members.id })
              .from(members)
              .where(and(eq(members.id, input.memberId), eq(members.orgId, tenant.orgId)))
          )[0]
          if (!orgMember) {
            throw new TRPCError({ code: 'NOT_FOUND', message: '조직 멤버를 찾을 수 없습니다' })
          }
          const existing = (
            await tx
              .select({ id: projectMembers.id })
              .from(projectMembers)
              .where(
                and(
                  eq(projectMembers.projectId, input.projectId),
                  eq(projectMembers.memberId, input.memberId),
                ),
              )
          )[0]
          if (existing)
            throw new TRPCError({ code: 'CONFLICT', message: '이미 프로젝트 멤버입니다' })
          await tx.insert(projectMembers).values({
            id: uuidv7(),
            orgId: tenant.orgId,
            projectId: input.projectId,
            memberId: input.memberId,
            role: input.role,
          })
          return { ok: true as const }
        })
      }),

    remove: authedProcedure
      .input(z.object({ projectId: z.string().uuid(), projectMemberId: z.string().uuid() }))
      .mutation(async ({ ctx, input }) => {
        const tenant = await ctx.tenants.forProject(input.projectId)
        await tenant.run(async (tx) => {
          await requireProjectAccess(tx, input.projectId, ctx.user.id, 'manage')
          await tx
            .delete(projectMembers)
            .where(
              and(
                eq(projectMembers.id, input.projectMemberId),
                eq(projectMembers.projectId, input.projectId),
              ),
            )
        })
        await ctx.hub.recheckChannel({ orgId: tenant.orgId, projectId: input.projectId })
        return { ok: true as const }
      }),
  }),
})
