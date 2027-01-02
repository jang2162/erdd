import {
  checkConfig,
  ConfigError,
  coreBase,
  encryptionConfig,
  extendFragment,
  mergeFragments,
  publicConfig,
  type CheckResult,
  type ConfigFragment,
  type CoreBaseValues,
  type EncryptionValues,
} from '@sillplate/config'
import { authConfig, type AuthValues } from '@sillplate/auth/config'
import { dbConfig, type DbValues } from '@sillplate/db'
import { telemetryConfig, type TelemetryValues } from '@sillplate/telemetry/config'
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
  /** 브라우저로 여는 주소. 로그의 링크, 쿠키의 `Secure`, 패스키의 호스트가 여기서 나온다. */
  publicUrl: string
  /** 로그인 쿠키에 서명하는 키. */
  authSecret: string
  /** 인증 앱의 비밀값을 암호화하는 키. */
  encryptionKeys: string
  log: { level: string; format: 'json' | 'pretty' }
  /** `/api/config` 로 내는 값. 스키마에서 공개로 표시한 것만 든다. */
  publicValues: Record<string, unknown>
}

type Env = Record<string, string | undefined>

/** 프록시는 대개 같은 서버나 같은 Docker 네트워크에 있다. 비워 두면 모두가 프록시의 주소 하나로 보인다. */
const TRUST_PROXY = 'loopback,linklocal,uniquelocal'

const core: ConfigFragment[] = [
  extendFragment(coreBase, { TRUST_PROXY: { selfhostDefault: TRUST_PROXY } }),
  authConfig,
  encryptionConfig,
  dbConfig,
  telemetryConfig,
]

const service = z.object({})

/** 없어진 이름. `.env` 에 남아 있으면 알리기만 하고 쓰지 않는다. */
const retired = {
  ADMIN_EMAIL: '첫 관리자는 첫 설정에서 만듭니다. 이 줄을 지우세요.',
  ADMIN_PASSWORD: '첫 관리자는 첫 설정에서 만듭니다. 이 줄을 지우세요.',
}

export const schema: ConfigFragment = mergeFragments(core, service)

/** 설정을 검증한다. 틀린 값을 모두 모아 돌려준다. */
export function check(source: Env): CheckResult {
  // 기본값이 있어도 core 는 이 이름이 없으면 「모든 사람이 프록시의 주소 하나로 보인다」고 경고한다. 사실이 아니므로 채워서 넘긴다.
  const env = source['TRUST_PROXY'] ? source : { ...source, TRUST_PROXY }
  // 가입, 한도, 인스턴스 관리가 아직 없다. 조직이 나뉘어 있다는 것만으로 고객을 받을 수는 없다.
  return checkConfig({ core, service, env, selfhostOnly: true, retired })
}

export function loadConfig(source: Env, onWarning: (message: string) => void = () => {}): Config {
  const result = check(source)
  for (const warning of result.warnings) onWarning(warning)
  if (!result.ok) throw new ConfigError(result.issues)
  const v = result.values as CoreBaseValues &
    AuthValues &
    EncryptionValues &
    DbValues &
    TelemetryValues
  return {
    database: { url: v.DATABASE_URL, poolMax: v.DATABASE_POOL_MAX },
    migrateOnStart: v.MIGRATE_ON_START,
    host: v.HOST,
    port: v.PORT,
    // 위의 selfhostDefault 가 있어 늘 있다.
    trustProxy: v.TRUST_PROXY!,
    publicUrl: v.PUBLIC_URL,
    authSecret: v.AUTH_SECRET,
    encryptionKeys: v.SECRET_ENCRYPTION_KEYS,
    log: { level: v.LOG_LEVEL, format: v.LOG_FORMAT },
    publicValues: publicConfig(result.values, schema),
  }
}
