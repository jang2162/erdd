import { sql } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { hashToken } from './token.js'

/**
 * 쿠키 값에서 `sessions.id` 를 만든다. DB 에는 해시만 둔다 — DB 나 덤프를 읽은 사람이 그 값으로 로그인하지 못한다.
 * 쿠키를 읽는 자리는 전부 이 함수를 거친다.
 */
export const sessionIdOf = (cookie: string): string => hashToken(cookie)

/**
 * 해시하지 않은 세션을 해시로 바꾼다. 마이그레이션 `0016` 과 같은 일이고 여러 번 해도 같다.
 *
 * 뜰 때마다 하는 것은 0.9.0 으로 되돌렸다가 다시 올린 서버 때문이다. 그사이 0.9.0 이 원문으로 넣은 행은 이미 끝난
 * 마이그레이션이 다시 보지 않는다. 두면 그 사람들은 로그아웃되고 원문이 만료까지 DB 에 남는다.
 */
export async function hashLegacySessions(db: Db): Promise<void> {
  await db.execute(
    sql`UPDATE sessions SET id = encode(sha256(convert_to(id, 'UTF8')), 'hex') WHERE length(id) <> 64`,
  )
}
