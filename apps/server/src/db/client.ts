import { createDb as createCoreDb } from '@sillplate/db'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import type pg from 'pg'
import type { DatabaseConfig } from '../config.js'
import * as schema from './schema.js'

export type Db = NodePgDatabase<typeof schema>
/** `db.transaction(cb)`이 콜백에 넘기는 값. drizzle에서 중첩 transaction은 SAVEPOINT다. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
/**
 * 자체 트랜잭션을 열든 호출자의 트랜잭션 위에서 돌든 상관없는 코드가 받는 타입.
 * 이것을 받는 함수는 "트랜잭션 안인가"를 묻는 플래그가 필요 없다.
 */
export type DbOrTx = Db | Tx

export type DbHandle = {
  db: Db
  pool: pg.Pool
  close: () => Promise<void>
}

/**
 * DB 연결 풀. 연결을 15초, 질의를 30초 안에 얻지 못하면 실패한다 — 제한이 없으면 DB 가 멈췄을 때 요청이 끝없이 쌓인다.
 * 연결 쪽을 더 짧게 잡지 않는다. 큰 push 가 풀을 다 쥐고 있으면 기다리면 될 요청이 500 이 된다.
 * 마이그레이션은 오래 걸릴 수 있어 `limits: false` 로 연다(core 도 제한이 있는 풀을 거절한다).
 */
export function openDb(
  config: DatabaseConfig,
  opts: { onError?: (err: Error) => void; limits?: boolean } = {},
): DbHandle {
  const handle = createCoreDb(
    { DATABASE_URL: config.url, DATABASE_POOL_MAX: config.poolMax },
    {
      ...(opts.onError === undefined ? {} : { onError: opts.onError }),
      connectionTimeoutMs: 15_000,
      ...(opts.limits === false ? {} : { queryTimeoutMs: 30_000 }),
    },
  )
  return {
    db: drizzle(handle.pool, { schema }),
    pool: handle.pool,
    close: () => handle.close(),
  }
}

/** 로그인 쪽 테이블을 쓰는 트랜잭션. 계정을 만드는 자리는 pg 의 연결(`client`)이 함께 필요하다. 둘은 같은 연결이다. */
export async function inLoginTransaction<T>(
  pool: pg.Pool,
  work: (tx: Db, client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(drizzle(client, { schema }), client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }
}
