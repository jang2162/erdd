import { adoptAccounts } from '@sillplate/auth'
import type pg from 'pg'
import { realEmail } from './no-email.js'
import { isLocked } from './rollback.js'

type OldUser = { id: string; email: string; name: string; role: 'admin' | 'user'; hash: string }

/**
 * `users` 의 계정을 로그인의 표(`core`)로 옮긴다. `migrate` 와 서버가 뜰 때마다 부르고, 여러 번 불러도 같다 — 앞 버전이 떠 있던
 * 동안 바뀐 비밀번호와 가입한 사람을 가져온다.
 */
export async function adoptUsers(pool: pg.Pool, log: (line: string) => void): Promise<void> {
  const { rows } = await pool.query<OldUser>(
    `SELECT id, email, name, role, password_hash AS hash FROM public.users ORDER BY created_at, id`,
  )
  await adoptAccounts(pool, {
    accounts: rows.map(({ id, email, name, role, hash }) => ({
      id,
      email: realEmail(email),
      name,
      role,
      // 잠긴 것은 비밀번호가 아니다. 옮기면 그 사람이 이 버전에서도 로그인하지 못한다.
      passwordHash: isLocked(hash) ? null : hash,
      // 조직과 멤버는 이 앱의 표만 정한다.
      organizations: [],
    })),
    organizations: [],
    onWarning: log,
  })
}
