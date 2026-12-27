import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('.', import.meta.url))
const files = globSync('**/*.ts', { cwd: SRC })
  .filter((f) => !f.endsWith('.test.ts') && !f.startsWith('testing/'))
  .sort()
/** 주석을 뺀 코드에서 찾는다. */
const using = (pattern: RegExp, among = files) =>
  among.filter((f) =>
    pattern.test(readFileSync(`${SRC}/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')),
  )

/** 조직을 확인하지 않고 닿는 자리가 늘면 여기서 걸린다. 규칙은 docs/guides/tenancy.md. */
describe('조직 데이터에 닿는 자리', () => {
  it('모든 조직이 보이는 문은 정한 곳만 연다', () => {
    // cli.ts 는 뜰 때 전역 라이브러리의 예시를 넣는다.
    expect(using(/tenancy\.system|\{ system \} = tenancy/)).toEqual(['cli.ts', 'system.ts'])
    expect(using(/\bwithSystem(Client)?\b/)).toEqual(['tenant.ts'])
  })

  it('확인하지 않고 조직의 문을 여는 곳은 system.ts 와 실시간 재확인뿐이다', () => {
    expect(using(/tenancy\s*\.org\(/)).toEqual(['system.ts', 'ws.ts'])
    expect(using(/\bwithTenant(Client)?\b/)).toEqual(['tenant.ts'])
  })

  it('조직 데이터의 라우터와 서비스는 로그인용 DB 를 쓰지 않는다', () => {
    const orgData = files.filter((f) =>
      /^(routers\/(project|model|revision|snapshot|resource|promotion)|services\/(perm|model-store|mutation|mutate-publish|promote|resource-library|library-import))\.ts$/.test(
        f,
      ),
    )
    expect(orgData).toHaveLength(13)
    expect(using(/loginDb|db\/client/, orgData)).toEqual([])
  })

  it('DB 역할과 조직 설정은 core 만 바꾼다', () => {
    expect(using(/SET\s+(LOCAL\s+)?ROLE|app\.org_id|app\.system/i)).toEqual([])
  })
})
