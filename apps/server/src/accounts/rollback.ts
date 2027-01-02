import type pg from 'pg'

/**
 * 앞 버전(0.11)은 2단계 인증을 모르고 비밀번호만 보고 들인다. 되돌리기 전에 `users.password_hash` 에 이 표시를 붙이면 그 버전의
 * 해시 형식이 아니게 되어 맞는 비밀번호도 틀린 것이 된다. 이 버전은 비밀번호를 `core` 에서 읽으므로 붙어 있어도 그대로 로그인된다.
 */
const LOCKED = 'locked:'

export const isLocked = (hash: string): boolean => hash.startsWith(LOCKED)

/** 잠근 뒤 되돌리기 전에 비밀번호를 바꿔도 잠금이 풀리지 않게 한다. `value` 는 새 해시의 SQL 이다. */
export const keepingLock = (value: string): string =>
  `CASE WHEN starts_with(password_hash, '${LOCKED}') THEN '${LOCKED}' || ${value} ELSE ${value} END`

export type RollbackLock = {
  /** 앞 버전에서 로그인하지 못하게 된 사람의 사용자 이름. */
  locked: string[]
  /** 앞 버전에 들어갈 수 있는 관리자가 남았는가. */
  adminLeft: boolean
}

/** 지금 2단계 인증을 켠 사람만 잠근다. 다시 부르면 그사이 끈 사람은 풀린다. */
export async function lockForRollback(pool: pg.Pool): Promise<RollbackLock> {
  await pool.query(
    `UPDATE public.users o
     SET password_hash = CASE WHEN u.second_factor THEN $1 || o.password_hash ELSE substr(o.password_hash, length($1) + 1) END
     FROM core."user" u WHERE u.id = o.id AND u.second_factor <> starts_with(o.password_hash, $1)`,
    [LOCKED],
  )
  const { rows } = await pool.query<{ username: string; locked: boolean; admin: boolean }>(
    `SELECT u.username, starts_with(o.password_hash, $1) AS locked, o.role = 'admin' AND o.is_active AS admin
     FROM core."user" u JOIN public.users o ON o.id = u.id ORDER BY u.username`,
    [LOCKED],
  )
  return {
    locked: rows.filter((r) => r.locked).map((r) => r.username),
    adminLeft: rows.some((r) => r.admin && !r.locked),
  }
}

/**
 * 다시 올린 서버가 푼다. **`migrate` 가 아니라 새 서버가 뜰 때 부른다** — 앞 버전이 아직 떠 있는 동안 풀면 그사이 비밀번호만으로
 * 들어온다.
 */
export async function unlockAfterUpgrade(pool: pg.Pool): Promise<void> {
  await pool.query(
    `UPDATE public.users SET password_hash = substr(password_hash, length($1) + 1) WHERE starts_with(password_hash, $1)`,
    [LOCKED],
  )
}
