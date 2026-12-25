import {
  checkConfig,
  ConfigError,
  coreBase,
  env,
  extendFragment,
  mergeFragments,
  publicConfig,
  type CheckResult,
  type ConfigFragment,
} from '@sillplate/config'
import { dbConfig } from '@sillplate/db'
import { telemetryConfig } from '@sillplate/telemetry/config'
import { z } from 'zod'

export { ConfigError }

export type DatabaseConfig = { url: string; poolMax: number }

export type Config = {
  database: DatabaseConfig
  migrateOnStart: boolean
  host: string
  port: number
  /** 이 주소에서 온 연결의 `X-Forwarded-For` 만 믿는다(쉼표 목록). */
  trustProxy: string
  /** 세션 쿠키에 `Secure` 를 붙이는가. */
  secureCookies: boolean
  /** 최초 관리자. 둘 다 있을 때만 있다. */
  bootstrapAdmin: { email: string; password: string } | null
  log: { level: string; format: 'json' | 'pretty' }
  /** `/api/config` 로 내는 값. 스키마에서 공개로 표시한 것만 든다. */
  publicValues: Record<string, unknown>
}

type Env = Record<string, string | undefined>

const core: ConfigFragment[] = [
  extendFragment(coreBase, {
    // core 에서는 필수지만 지금까지의 설치에는 없다. 이 값을 쓰는 기능이 아직 없어 틀려도 고장 나지 않는다.
    PUBLIC_URL: { selfhostDefault: 'http://localhost:3000' },
    // 프록시는 대개 같은 서버나 같은 Docker 네트워크에 있다. 비워 두면 모두가 프록시의 주소 하나로 보인다.
    TRUST_PROXY: { selfhostDefault: 'loopback,linklocal,uniquelocal' },
  }),
  dbConfig,
  telemetryConfig,
]

/**
 * 이 앱의 것. `ERDD_` 를 붙이지 않은 것은 의도다 — `NODE_ENV` 는 표준 이름이고, 최초 관리자의 둘은 core 의 로그인이 나오면
 * `INITIAL_ADMIN_*` 으로 바뀐다. 지금 바꾸면 이미 설치한 사람이 같은 값을 두 번 고친다.
 */
const service = z.object({
  NODE_ENV: env(z.string().optional(), {
    description:
      '`production`이면 세션 쿠키에 `Secure`를 붙인다. HTTPS가 아니면 로그인되지 않는다. 이미지에는 `production`이 정해져 있다.',
    example: 'production',
  }),
  ADMIN_EMAIL: env(z.string().optional(), {
    description:
      '최초 관리자의 이메일. `ADMIN_PASSWORD`와 함께 있고 그 이메일의 계정이 없을 때만 계정을 만든다.',
    example: 'admin@example.com',
  }),
  ADMIN_PASSWORD: env(z.string().optional(), {
    description: '최초 관리자의 비밀번호. 이미 있는 계정의 비밀번호는 바꾸지 않는다.',
    secret: true,
  }),
})

export const schema: ConfigFragment = mergeFragments(core, service)

/** 설정을 검증한다. 틀린 값을 모두 모아 돌려준다. */
export function check(source: Env): CheckResult {
  // NODE_ENV 를 읽는다고 해서 Node 와 이미지가 두는 NODE_VERSION, NODE_PATH 까지 오타로 알리지 않는다.
  const env = Object.fromEntries(
    Object.entries(source).filter(([key]) => !/^NODE_(?!ENV$)/.test(key)),
  )
  const result = checkConfig({ core, service, env })
  if (!result.ok || result.values['DEPLOYMENT_MODE'] !== 'cloud') return result
  // 가입, 한도, 인스턴스 관리가 아직 없다. 조직이 나뉘어 있다는 것만으로 고객을 받을 수는 없다.
  return {
    ok: false,
    warnings: result.warnings,
    issues: [
      {
        key: 'DEPLOYMENT_MODE',
        message: '이 버전은 cloud를 지원하지 않습니다. selfhost를 쓰세요.',
      },
    ],
  }
}

export function loadConfig(source: Env, onWarning: (message: string) => void = () => {}): Config {
  const result = check(source)
  for (const warning of result.warnings) onWarning(warning)
  if (!result.ok) throw new ConfigError(result.issues)
  const v = result.values as Record<string, never> & {
    DATABASE_URL: string
    DATABASE_POOL_MAX: number
    MIGRATE_ON_START: boolean
    HOST: string
    PORT: number
    TRUST_PROXY: string
    NODE_ENV?: string
    ADMIN_EMAIL?: string
    ADMIN_PASSWORD?: string
    LOG_LEVEL: string
    LOG_FORMAT: 'json' | 'pretty'
  }
  return {
    database: { url: v.DATABASE_URL, poolMax: v.DATABASE_POOL_MAX },
    migrateOnStart: v.MIGRATE_ON_START,
    host: v.HOST,
    port: v.PORT,
    trustProxy: v.TRUST_PROXY,
    secureCookies: v.NODE_ENV === 'production',
    bootstrapAdmin:
      v.ADMIN_EMAIL && v.ADMIN_PASSWORD
        ? { email: v.ADMIN_EMAIL, password: v.ADMIN_PASSWORD }
        : null,
    log: { level: v.LOG_LEVEL, format: v.LOG_FORMAT },
    publicValues: publicConfig(result.values, schema),
  }
}
