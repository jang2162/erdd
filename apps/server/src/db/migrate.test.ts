import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDbMode, getMigrationStatus } from '@sillplate/db'
import type pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { createScratchDb, FIXTURE_090, TEST_TABLES, type ScratchDb } from '../testing/db.js'
import { CORE_SOURCES, migrate, serviceMigrator } from './migrate.js'

const url = process.env.DATABASE_URL
const DRIZZLE = fileURLToPath(new URL('../../drizzle', import.meta.url))
type Journal = { entries: { idx: number; tag: string; when: number }[] }

describe.skipIf(!url)('migrate', () => {
  const open: ScratchDb[] = []
  const scratch = async (file?: URL) => {
    const db = await createScratchDb(file)
    open.push(db)
    return db
  }
  afterEach(async () => {
    for (const db of open.splice(0)) await db.drop()
  })

  const pending = (pool: pg.Pool, dir?: string) => serviceMigrator(undefined, dir).pending({ pool })
  /** 마이그레이션 폴더를 베껴 저널을 고친다. */
  const withJournal = async (
    edit: (journal: Journal, dir: string) => void,
    work: (dir: string) => Promise<void>,
  ) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'erdd-migrate-'))
    try {
      cpSync(DRIZZLE, dir, { recursive: true })
      const file = path.join(dir, 'meta/_journal.json')
      const journal = JSON.parse(readFileSync(file, 'utf8')) as Journal
      edit(journal, dir)
      writeFileSync(file, JSON.stringify(journal))
      await work(dir)
    } finally {
      rmSync(dir, { recursive: true })
    }
  }

  it('빈 DB 를 올리고, 두 번째는 할 일이 없다', async () => {
    const { pool } = await scratch()
    expect(await pending(pool)).toBeGreaterThan(16)
    const log: string[] = []
    await migrate(pool, (line) => log.push(line))
    expect(log).toContain('DB 모드: roles')
    expect(await getDbMode(pool)).toBe('roles')
    expect(
      await getMigrationStatus({ pool, sources: CORE_SOURCES, service: serviceMigrator() }),
    ).toMatchObject({ pending: [], servicePending: 0 })

    log.length = 0
    await migrate(pool, (line) => log.push(line))
    expect(log).toContain('erdd: 적용할 것이 없습니다')
  })

  it('0.9.0 의 DB 를 행을 잃지 않고 올린다', async () => {
    const { pool } = await scratch(FIXTURE_090)
    const counts = async () => {
      const out: Record<string, number> = {}
      for (const t of TEST_TABLES) {
        const { rows } = await pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM public.${t}`,
        )
        out[t] = rows[0]!.n
      }
      return out
    }
    const before = await counts()
    expect(Object.values(before).every((n) => n > 0)).toBe(true)
    await migrate(pool)
    expect(await counts()).toEqual(before)
    expect(await pending(pool)).toBe(0)
  })

  it('이미 적용한 것보다 앞선 새 파일이 있으면 멈춘다 — Drizzle 은 말없이 건너뛴다', async () => {
    const { pool } = await scratch()
    await migrate(pool)
    await withJournal(
      (journal, dir) => {
        writeFileSync(path.join(dir, '9999_late.sql'), 'CREATE TABLE late (id int);')
        journal.entries.push({
          ...journal.entries[3]!,
          tag: '9999_late',
          when: journal.entries[3]!.when + 1,
        })
      },
      async (dir) => {
        await expect(migrate(pool, undefined, dir)).rejects.toThrow('_journal.json')
        await expect(pending(pool, dir)).rejects.toThrow('_journal.json')
      },
    )
  })

  it('더 새로운 버전이 올린 DB 에서도 남은 것이 0 이다 — 되돌린 앱이 떠야 한다', async () => {
    const { pool } = await scratch()
    await migrate(pool)
    await withJournal(
      (journal) => void journal.entries.pop(),
      async (dir) => {
        expect(await pending(pool, dir)).toBe(0)
        await migrate(pool, undefined, dir)
      },
    )
  })
})
