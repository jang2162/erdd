import { getDbMode, withSystemClient, withTenantClient, type DbMode } from '@sillplate/db'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import type pg from 'pg'
import * as schema from './db/schema.js'

/**
 * 조직 데이터를 읽고 쓰는 트랜잭션. `Tenant.run`·`Scope.run` 안에서만 생긴다.
 * **`transaction` 이 없다.** 이 연결 위의 Drizzle 은 `transaction()` 에서 SAVEPOINT 가 아니라 `BEGIN`·`COMMIT` 을 보내므로,
 * 안에서 부르면 바깥 트랜잭션이 먼저 커밋되고 조직도 풀린다.
 */
export type OrgTx = Pick<
  NodePgDatabase<typeof schema>,
  'select' | 'insert' | 'update' | 'delete' | 'execute'
>

/**
 * 조직 데이터에 닿는 문. 던지면 되돌린다.
 * `run` 안에서 다른 `run`, 풀, 비밀번호 해시, 큰 파일 해석을 부르지 않는다 — 연결을 둘 쥐면 풀이 찼을 때 서로 기다린다.
 */
export type Scope = { run<T>(work: (tx: OrgTx) => Promise<T>): Promise<T> }

/** 조직 하나의 데이터만 보이는 문. */
export type Tenant = Scope & {
  orgId: string
  /** 여러 테이블을 한 시점으로 읽는다(repeatable read). */
  snapshot<T>(work: (tx: OrgTx) => Promise<T>): Promise<T>
}

/**
 * core 의 `withTenantClient`·`withSystemClient` 를 Drizzle 로 쓰게 잇는다. DB 역할과 `app.org_id` 는 core 만 정한다 — 이 앱의 코드는
 * `SET ROLE` 도 `app.org_id` 도 쓰지 않는다.
 *
 * **여기의 둘은 부른 사람을 확인하지 않는다.** 요청을 처리하는 코드는 `ctx.tenants`(system.ts)로 얻는다.
 */
export type Tenancy = {
  org: (orgId: string) => Tenant
  /** 모든 조직이 보인다. 쓰는 곳은 system.ts 가 정한다. */
  system: Scope
}

export function createTenancy(pool: pg.Pool): Tenancy {
  let known: DbMode | undefined
  /** 한 번 정해지면 바뀌지 않는다. DB 에 닿지 못했으면 다음에 다시 묻는다. */
  const dbMode = async (): Promise<DbMode> => {
    known ??= (await getDbMode(pool)) ?? undefined
    if (known === undefined) throw new Error('DB 모드가 없습니다. 마이그레이션을 먼저 실행하세요')
    return known
  }

  /** core 가 연 트랜잭션의 연결 위에 Drizzle 을 얹는다. */
  const onClient =
    <T>(work: (tx: OrgTx) => Promise<T>) =>
    (client: pg.PoolClient): Promise<T> => {
      const tx = drizzle(client, { schema })
      tx.transaction = () => {
        throw new Error('조직의 트랜잭션 안에서 transaction()을 부를 수 없습니다')
      }
      return work(tx)
    }

  return {
    org: (orgId) => ({
      orgId,
      run: async (work) => withTenantClient(pool, orgId, onClient(work), await dbMode()),
      snapshot: async (work) =>
        withTenantClient(pool, orgId, onClient(work), await dbMode(), {
          isolationLevel: 'repeatable read',
        }),
    }),
    system: { run: async (work) => withSystemClient(pool, onClient(work), await dbMode()) },
  }
}
