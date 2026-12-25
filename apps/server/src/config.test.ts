import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { check, ConfigError, loadConfig } from './config.js'
import { CONFIG_DOC, renderConfigDoc } from './config-files.js'

const URL_ = 'postgres://postgres@db:5432/erdd'

describe('설정', () => {
  it('0.9.0 의 compose 가 넘기던 값만으로 뜬다', () => {
    // 비어 있는 ADMIN_* 은 없는 것과 같다.
    const config = loadConfig({
      DATABASE_URL: URL_,
      NODE_ENV: 'production',
      ADMIN_EMAIL: '',
      ADMIN_PASSWORD: '',
    })
    expect(config).toMatchObject({
      port: 3000,
      host: '0.0.0.0',
      secureCookies: true,
      bootstrapAdmin: null,
      database: { url: URL_, poolMax: 10 },
    })
  })

  it('최초 관리자는 둘 다 있을 때만 있다', () => {
    const admin = { ADMIN_EMAIL: 'a@t.dev', ADMIN_PASSWORD: 'secret-pass' }
    expect(loadConfig({ DATABASE_URL: URL_, ...admin }).bootstrapAdmin).toEqual({
      email: 'a@t.dev',
      password: 'secret-pass',
    })
    expect(loadConfig({ DATABASE_URL: URL_, ADMIN_EMAIL: 'a@t.dev' }).bootstrapAdmin).toBeNull()
  })

  it('틀린 값을 한 번에 모두 알리고, 비밀은 보이지 않는다', () => {
    const run = () =>
      loadConfig({ PORT: 'abc', TRUST_PROXY: '0.0.0.0/0', ADMIN_PASSWORD: 'secret-pass' })
    expect(run).toThrow(ConfigError)
    try {
      run()
    } catch (e) {
      const { message } = e as Error
      expect(message).toContain('DATABASE_URL')
      expect(message).toContain('PORT')
      expect(message).toContain('TRUST_PROXY')
      expect(message).not.toContain('secret-pass')
    }
  })

  it('오타는 알리고, Node 와 이미지가 두는 변수는 알리지 않는다', () => {
    const warnings = (env: Record<string, string>) =>
      check({ DATABASE_URL: URL_, NODE_ENV: 'production', ...env }).warnings
    expect(warnings({ NODE_VERSION: '24', NODE_PATH: '/x', NODE_OPTIONS: '' })).toEqual([])
    expect(warnings({ DATABASE_POOL: '3' }).join()).toContain('DATABASE_POOL')
  })

  it('cloud 로는 뜨지 않는다', () => {
    const result = check({
      DATABASE_URL: URL_,
      DEPLOYMENT_MODE: 'cloud',
      PUBLIC_URL: 'https://erdd.example.com',
    })
    expect(result).toMatchObject({ ok: false, issues: [{ key: 'DEPLOYMENT_MODE' }] })
  })

  it('화면에 내는 값에 비밀이 없다', () => {
    const { publicValues } = loadConfig({ DATABASE_URL: URL_, ADMIN_PASSWORD: 'secret-pass' })
    expect(publicValues).toEqual({
      deploymentMode: 'selfhost',
      publicUrl: 'http://localhost:3000',
    })
  })

  it('문서가 스키마와 같다 — 다르면 pnpm -C apps/server gen:config', () => {
    expect(readFileSync(CONFIG_DOC, 'utf8')).toBe(renderConfigDoc())
  })
})
