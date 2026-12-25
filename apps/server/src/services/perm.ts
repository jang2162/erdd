import { TRPCError } from '@trpc/server'
import { and, eq } from 'drizzle-orm'
import type { OrgTx } from '../tenant.js'
import { members, projectMembers, projects } from '../db/schema.js'

/** 딸린 것의 `NOT_FOUND` 를 요청한 것의 문구로 바꾼다 — 문구가 다르면 그것만으로 있는지가 드러난다. */
export async function hideAs<T>(message: string, check: Promise<T>): Promise<T> {
  try {
    return await check
  } catch (err) {
    if (err instanceof TRPCError && err.code === 'NOT_FOUND')
      throw new TRPCError({ code: 'NOT_FOUND', message })
    throw err
  }
}

export type OrgRole = 'owner' | 'admin' | 'member'
export type ProjectRole = 'admin' | 'editor' | 'viewer'

export async function getOrgMember(
  db: OrgTx,
  orgId: string,
  userId: string,
): Promise<{ id: string; role: OrgRole } | undefined> {
  const rows = await db
    .select({ id: members.id, role: members.role })
    .from(members)
    .where(and(eq(members.orgId, orgId), eq(members.userId, userId)))
  return rows[0]
}

/** Org Owner/Admin만 통과시킨다. 조직 멤버 관리·초대가 같은 기준을 쓴다. */
export async function requireOrgManager(
  db: OrgTx,
  orgId: string,
  userId: string,
): Promise<{ id: string; role: OrgRole }> {
  const me = await getOrgMember(db, orgId, userId)
  if (!me || (me.role !== 'owner' && me.role !== 'admin')) {
    throw new TRPCError({ code: 'FORBIDDEN', message: '조직 관리 권한이 없습니다' })
  }
  return me
}

/** 두 역할에서 할 수 있는 일을 정한다. 요청(`getProjectAccess`)과 실시간 연결의 재확인이 같은 판정을 쓴다. */
export function projectRights(orgRole: OrgRole | undefined, projectRole: ProjectRole | undefined) {
  const isOrgManager = orgRole === 'owner' || orgRole === 'admin'
  return {
    canManage: isOrgManager || projectRole === 'admin',
    canView: isOrgManager || projectRole !== undefined,
    canEdit: isOrgManager || projectRole === 'admin' || projectRole === 'editor',
  }
}

export type ProjectAccess = {
  project: typeof projects.$inferSelect
  orgRole: OrgRole | undefined
  projectRole: ProjectRole | undefined
  /** Org Owner/Admin 또는 Project Admin */
  canManage: boolean
  /** 조회 가능 여부 */
  canView: boolean
  /** 스키마 편집 가능(Org Owner/Admin ∨ Project Admin/Editor) */
  canEdit: boolean
}

export async function getProjectAccess(
  db: OrgTx,
  projectId: string,
  userId: string,
): Promise<ProjectAccess | undefined> {
  const project = (await db.select().from(projects).where(eq(projects.id, projectId)))[0]
  if (!project) return undefined
  const orgMember = await getOrgMember(db, project.orgId, userId)
  let projectRole: ProjectRole | undefined
  if (orgMember) {
    const pm = (
      await db
        .select({ role: projectMembers.role })
        .from(projectMembers)
        .where(
          and(eq(projectMembers.projectId, projectId), eq(projectMembers.memberId, orgMember.id)),
        )
    )[0]
    projectRole = pm?.role
  }
  return {
    project,
    orgRole: orgMember?.role,
    projectRole,
    ...projectRights(orgMember?.role, projectRole),
  }
}

/**
 * **볼 수 없는 프로젝트는 없는 프로젝트와 똑같이 답한다**(코드와 문구까지). 갈라지면 ID 를 던져 있는지를 물을 수 있다.
 * 볼 수는 있는데 고치거나 관리할 수 없으면 `FORBIDDEN` 이다 — 이미 아는 사람에게 숨길 것이 없고, 할 일이 다르다.
 */
export async function requireProjectAccess(
  db: OrgTx,
  projectId: string,
  userId: string,
  level: 'view' | 'edit' | 'manage',
): Promise<ProjectAccess> {
  const access = await getProjectAccess(db, projectId, userId)
  if (!access?.canView)
    throw new TRPCError({ code: 'NOT_FOUND', message: '프로젝트를 찾을 수 없습니다' })
  const allowed = level === 'view' || (level === 'edit' ? access.canEdit : access.canManage)
  if (!allowed)
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: '이 프로젝트에서 이 작업을 할 권한이 없습니다',
    })
  return access
}
