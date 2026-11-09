import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readDistributionFile, subscriptionPath } from './dict-file.js'

describe('subscriptionPath', () => {
  const cwd = '/work/proj'
  it('프로젝트 루트 기준 POSIX 상대 경로로 정규화한다', () => {
    expect(subscriptionPath(cwd, './vendor/../vendor/std.erdd-lib.yaml')).toBe(
      'vendor/std.erdd-lib.yaml',
    )
    expect(subscriptionPath(cwd, '/work/proj/lib/a.yaml')).toBe('lib/a.yaml')
  })
  it('.erdd/model/ 안과 루트 밖을 거부한다', () => {
    expect(() => subscriptionPath(cwd, '.erdd/model/std.erdd-lib.yaml')).toThrow(/\.erdd\/model\//)
    expect(() => subscriptionPath(cwd, '../other/std.erdd-lib.yaml')).toThrow(/프로젝트 안/)
    expect(() => subscriptionPath(cwd, '/tmp/std.erdd-lib.yaml')).toThrow(/프로젝트 안/)
  })
  it('.erdd/lib/ 의 사전 파일은 받는다', () => {
    expect(subscriptionPath(cwd, '.erdd/lib/std.erdd-lib.yaml')).toBe('.erdd/lib/std.erdd-lib.yaml')
  })
  it('.erdd/model/ 안과 .erdd/model 자체를 거부한다', () => {
    expect(() => subscriptionPath(cwd, '.erdd/model/std.erdd-lib.yaml')).toThrow(
      expect.objectContaining({ code: 'USAGE' }),
    )
    expect(() => subscriptionPath(cwd, '.erdd/model')).toThrow(
      expect.objectContaining({ code: 'USAGE' }),
    )
  })
  it('.erdd/local/ 안과 .erdd/local 자체를 거부한다 — gitignore 라 다른 체크아웃에 없다', () => {
    for (const raw of ['.erdd/local/std.erdd-lib.yaml', '.erdd/local']) {
      expect(() => subscriptionPath(cwd, raw)).toThrow(
        expect.objectContaining({
          code: 'USAGE',
          message: expect.stringMatching(/\.erdd\/local\/.*다른 체크아웃/),
        }),
      )
    }
  })
  // 대소문자 무시 파일시스템(macOS·Windows)에서는 `.erdd/LOCAL/` 이 곧 `.erdd/local/` 이다.
  it('.erdd/model·.erdd/local 판정은 대소문자를 가리지 않고, 돌려주는 경로는 그대로다', () => {
    for (const raw of [
      '.erdd/LOCAL/x.erdd-lib.yaml',
      '.ERDD/MODEL/x.erdd-lib.yaml',
      '.Erdd/Local',
    ]) {
      expect(() => subscriptionPath(cwd, raw)).toThrow(expect.objectContaining({ code: 'USAGE' }))
    }
    expect(subscriptionPath(cwd, '.erdd/Lib/X.erdd-lib.yaml')).toBe('.erdd/Lib/X.erdd-lib.yaml')
  })
  it('..로 시작하는 이름의 디렉터리는 루트 밖이 아니다', () => {
    expect(subscriptionPath(cwd, '..vendor/a.yaml')).toBe('..vendor/a.yaml')
  })
})

describe('readDistributionFile', () => {
  it('배포 파일이 아니면 서버에서 내보낸 파일만 받는다고 멈춘다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'erdd-dict-file-'))
    await mkdir(join(dir, 'vendor'))
    await writeFile(
      join(dir, 'vendor/a.yaml'),
      'format: erdd-library\nformatVersion: 1\nlibrary: { name: x }\nwords: []\n',
    )
    await expect(readDistributionFile(dir, 'vendor/a.yaml')).rejects.toThrow(
      /서버에서 내보낸 파일만/,
    )
  })
  it('없는 파일은 경로를 담아 멈춘다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'erdd-dict-file-'))
    await expect(readDistributionFile(dir, 'vendor/none.yaml')).rejects.toThrow(/vendor\/none.yaml/)
  })
})
