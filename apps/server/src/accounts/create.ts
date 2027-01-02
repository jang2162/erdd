import type { CreatedAccount } from '@sillplate/auth'
import type pg from 'pg'
import { uuidv7 } from 'uuidv7'
import { noEmail } from './no-email.js'

type NewOrg = { name: string; kind: 'personal' | 'team'; ownerId: string }
export type NewUser = {
  id: string
  email: string
  name: string
  role: 'admin' | 'user'
  hash: string
}

async function insertOrg(client: pg.ClientBase, org: NewOrg): Promise<void> {
  const id = uuidv7()
  await client.query('INSERT INTO public.organizations (id, name, kind) VALUES ($1, $2, $3)', [
    id,
    org.name,
    org.kind,
  ])
  await client.query(
    `INSERT INTO public.members (id, org_id, user_id, role) VALUES ($1, $2, $3, 'owner')`,
    [uuidv7(), id, org.ownerId],
  )
}

/**
 * 계정을 만든 트랜잭션에서 이 앱의 줄(사용자, 개인 조직)을 넣는다. **여기를 빠뜨리면 로그인은 되는데 아무것도 할 수 없는
 * 계정이 된다** — 이 앱의 권한과 조직은 모두 이 표들에서 나온다.
 */
export async function insertUser(client: pg.ClientBase, user: NewUser): Promise<void> {
  await client.query(
    'INSERT INTO public.users (id, email, name, role, password_hash) VALUES ($1, $2, $3, $4, $5)',
    [user.id, user.email, user.name, user.role, user.hash],
  )
  await insertOrg(client, { name: `${user.name}의 공간`, kind: 'personal', ownerId: user.id })
}

/** 첫 관리자와 `admin create`. 첫 설정에서 적은 조직 이름으로 팀 조직을 하나 만든다. 개인 조직에는 사람을 초대할 수 없다. */
export async function saveAccount(client: pg.ClientBase, account: CreatedAccount): Promise<void> {
  const { id, username, role, orgId, organizationRole, passwordHash } = account
  await insertUser(client, {
    id,
    email: noEmail(username),
    name: username,
    role,
    hash: passwordHash!,
  })
  // 첫 설정의 계정만 owner 로 온다. 나중에 더한 관리자는 팀에 넣지 않는다.
  if (organizationRole !== 'owner') return
  const { rows } = await client.query<{ name: string }>(
    'SELECT name FROM core.organization WHERE id = $1',
    [orgId],
  )
  await insertOrg(client, { name: rows[0]!.name, kind: 'team', ownerId: id })
}
