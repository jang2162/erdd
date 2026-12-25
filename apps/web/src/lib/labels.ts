import type { Dialect } from '@erdd/core'

/** 조직과 프로젝트의 역할. 화면에는 이 이름만 쓴다. */
export const ROLE_LABEL: Record<'owner' | 'admin' | 'member' | 'editor' | 'viewer', string> = {
  owner: '소유자',
  admin: '관리자',
  member: '멤버',
  editor: '편집자',
  viewer: '열람자',
}

export const DIALECT_LABEL: Record<Dialect, string> = {
  postgresql: 'PostgreSQL',
  mysql: 'MySQL·MariaDB',
  oracle: 'Oracle',
  mssql: 'MSSQL',
}
