import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { check, ConfigError, loadConfig } from './config.js'
import { CONFIG_DOC, renderConfigDoc } from './config-files.js'
import { TEST_AUTH } from './testing/helpers.js'

const ENV = {
  DATABASE_URL: 'postgres://postgres@db:5432/erdd',
  PUBLIC_URL: 'https://erdd.example.com',
  ...TEST_AUTH,
}

describe('설정', () => {
  it('네 값만으로 뜬다', () => {
    expect(loadConfig(ENV)).toMatchObject({
      port: 3000,
      host: '0.0.0.0',
      // 프록시는 대개 같은 서버나 Docker 네트워크에 있다. 비우면 모두가 그 프록시의 주소 하나로 보인다.
      trustProxy: 'loopback,linklocal,uniquelocal',
      publicUrl: 'https://erdd.example.com',
      database: { url: ENV.DATABASE_URL, poolMax: 10 },
    })
  })

  it('공개 주소와 두 키는 기본값이 없다 — 없으면 말없이 틀리게 도는 값이다', () => {
    for (const key of ['PUBLIC_URL', 'AUTH_SECRET', 'SECRET_ENCRYPTION_KEYS']) {
      expect(check({ ...ENV, [key]: '' })).toMatchObject({ ok: false, issues: [{ key }] })
    }
  })

  it('0.11 까지의 ADMIN_* 은 남아 있어도 뜨고, 지우라고 알린다. 비어 있으면 알리지 않는다', () => {
    const { ok, warnings } = check({
      ...ENV,
      ADMIN_EMAIL: 'a@t.dev',
      ADMIN_PASSWORD: 'secret-pass',
    })
    expect(ok).toBe(true)
    expect(warnings.join()).toMatch(/ADMIN_EMAIL.*첫 설정.*ADMIN_PASSWORD/s)
    expect(warnings.join()).not.toContain('secret-pass')
    // compose 가 없는 값을 빈 글자로 넘긴다.
    expect(check({ ...ENV, ADMIN_EMAIL: '', ADMIN_PASSWORD: '' }).warnings).toEqual([])
  })

  it('틀린 값을 한 번에 모두 알리고, 비밀은 보이지 않는다', () => {
    const run = () =>
      loadConfig({ PORT: 'abc', TRUST_PROXY: '0.0.0.0/0', AUTH_SECRET: 'short-secret' })
    expect(run).toThrow(ConfigError)
    try {
      run()
    } catch (e) {
      const { message } = e as Error
      for (const key of ['DATABASE_URL', 'PORT', 'TRUST_PROXY', 'PUBLIC_URL', 'AUTH_SECRET'])
        expect(message).toContain(key)
      expect(message).not.toContain('short-secret')
    }
  })

  it('오타는 알리고, Node 와 이미지가 두는 변수는 알리지 않는다', () => {
    const warnings = (env: Record<string, string>) =>
      check({ ...ENV, NODE_ENV: 'production', ...env }).warnings
    expect(warnings({ NODE_VERSION: '24', NODE_PATH: '/x', NODE_OPTIONS: '' })).toEqual([])
    expect(warnings({ DATABASE_POOL: '3' }).join()).toContain('DATABASE_POOL')
  })

  it('cloud 로는 뜨지 않는다', () => {
    const result = check({ ...ENV, DEPLOYMENT_MODE: 'cloud' })
    expect(result).toMatchObject({ ok: false, issues: [{ key: 'DEPLOYMENT_MODE' }] })
  })

  it('화면에 내는 값에 비밀이 없다', () => {
    expect(loadConfig(ENV).publicValues).toEqual({
      deploymentMode: 'selfhost',
      publicUrl: 'https://erdd.example.com',
    })
  })

  it('문서가 스키마와 같다 — 다르면 pnpm -C apps/server gen:config', () => {
    expect(readFileSync(CONFIG_DOC, 'utf8')).toBe(renderConfigDoc())
  })
})
