import { TRPCError } from '@trpc/server'
import { and, count, eq, inArray, type SQL } from 'drizzle-orm'
import type { Db } from './db/client.js'
import {
  members,
  projects,
  promotionRequests,
  resourceItems,
  resourceLibraries,
} from './db/schema.js'
import { getOrgMember, type OrgRole } from './services/perm.js'
import type { OrgTx, Scope, Tenancy, Tenant } from './tenant.js'

/**
 * 조직을 가로지르는 일은 이 파일에만 있다. 여기서 쓰는 `tenancy.system` 은 모든 조직의 행이 보이므로, 질의마다 **부른 사람이
 * 멤버인 조직**으로 거르거나 조직의 것이 아닌 것(전역 라이브러리)만 다룬다.
 * 밖에서 쓰는 두 자리(처음 뜰 때의 예시 넣기, 실시간 연결의 재확인)까지 `tenant-access.test.ts` 가 목록을 지킨다.
 */

/** 라이브러리에 닿는 문. 전역이면 `orgId` 가 없고 모든 조직이 보이는 트랜잭션이다 — 언제나 라이브러리 ID 로 거른다. */
export type LibraryScope = Scope & { orgId: string | null }

/** 요청한 사람이 닿을 수 있는 조직의 문. 얻는 길이 전부 멤버인지를 지난다. */
export type Tenants = {
  /** 멤버가 아니면 `message` 로 거절한다. 없는 조직도 같다. */
  forOrg: (
    orgId: string,
    message: string,
  ) => Promise<Tenant & { member: { id: string; role: OrgRole } }>
  /** 아래의 넷은 ID 로 조직을 찾는다. 없는 것과 멤버가 아닌 조직의 것에 같은 답을 준다. */
  forProject: (projectId: string) => Promise<Tenant>
  forLibrary: (libraryId: string) => Promise<LibraryScope>
  forLibraryItem: (itemId: string) => Promise<LibraryScope>
  forRequest: (requestId: string) => Promise<Tenant>
  /** 전역 라이브러리를 읽고 쓴다. 쓰기 권한은 부르는 쪽이 확인한다. */
  global: Scope
  /** 내가 승인할 수 있는 대기 중인 승격 요청의 수. 내가 관리하는 조직이 여럿이면 모두 센다. */
  pendingPromotions: () => Promise<{ orgId: string; count: number }[]>
}

const notFound = (message: string) => new TRPCError({ code: 'NOT_FOUND', message })

export function tenantsFor(tenancy: Tenancy, loginDb: Db, userId: string): Tenants {
  const { system } = tenancy
  const mine = (orgId: SQL | typeof projects.orgId | typeof resourceLibraries.orgId) =>
    and(eq(members.orgId, orgId), eq(members.userId, userId))

  /** 라이브러리 한 줄을 읽어 문을 고른다. 볼 수 없으면 undefined. */
  async function libraryScope(
    find: (tx: OrgTx) => Promise<{ scope: string; orgId: string | null; member: string | null }[]>,
  ): Promise<LibraryScope | undefined> {
    const row = (await system.run(find))[0]
    if (row === undefined) return undefined
    if (row.scope === 'global') return { orgId: null, run: system.run }
    return row.orgId !== null && row.member !== null ? tenancy.org(row.orgId) : undefined
  }
  const libraryColumns = {
    scope: resourceLibraries.scope,
    orgId: resourceLibraries.orgId,
    member: members.id,
  }

  return {
    forOrg: async (orgId, message) => {
      const member = await getOrgMember(loginDb, orgId, userId)
      if (!member) throw new TRPCError({ code: 'FORBIDDEN', message })
      return { ...tenancy.org(orgId), member }
    },
    forProject: async (projectId) => {
      const rows = await system.run((tx) =>
        tx
          .select({ orgId: projects.orgId })
          .from(projects)
          .innerJoin(members, mine(projects.orgId))
          .where(eq(projects.id, projectId)),
      )
      if (!rows[0]) throw notFound('프로젝트를 찾을 수 없습니다')
      return tenancy.org(rows[0].orgId)
    },
    forLibrary: async (libraryId) => {
      const scope = await libraryScope((tx) =>
        tx
          .select(libraryColumns)
          .from(resourceLibraries)
          .leftJoin(members, mine(resourceLibraries.orgId))
          .where(eq(resourceLibraries.id, libraryId)),
      )
      if (!scope) throw notFound('라이브러리를 찾을 수 없습니다')
      return scope
    },
    forLibraryItem: async (itemId) => {
      const scope = await libraryScope((tx) =>
        tx
          .select(libraryColumns)
          .from(resourceItems)
          .innerJoin(resourceLibraries, eq(resourceLibraries.id, resourceItems.libraryId))
          .leftJoin(members, mine(resourceLibraries.orgId))
          .where(eq(resourceItems.id, itemId)),
      )
      if (!scope) throw notFound('항목을 찾을 수 없습니다')
      return scope
    },
    forRequest: async (requestId) => {
      const rows = await system.run((tx) =>
        tx
          .select({ orgId: projects.orgId })
          .from(promotionRequests)
          .innerJoin(projects, eq(projects.id, promotionRequests.projectId))
          .innerJoin(members, mine(projects.orgId))
          .where(eq(promotionRequests.id, requestId)),
      )
      if (!rows[0]) throw notFound('요청을 찾을 수 없습니다')
      return tenancy.org(rows[0].orgId)
    },
    global: system,
    pendingPromotions: async () => {
      const rows = await system.run((tx) =>
        tx
          .select({ orgId: members.orgId, count: count() })
          .from(promotionRequests)
          .innerJoin(resourceLibraries, eq(resourceLibraries.id, promotionRequests.libraryId))
          .innerJoin(
            members,
            and(mine(resourceLibraries.orgId), inArray(members.role, ['owner', 'admin'])),
          )
          .where(eq(promotionRequests.status, 'pending'))
          .groupBy(members.orgId),
      )
      return rows.map((row) => ({ orgId: row.orgId, count: Number(row.count) }))
    },
  }
}
