import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  LAYOUT_UNDO_FILE,
  readLayoutUndo,
  removeLayoutUndo,
  revertPlan,
  writeLayoutUndo,
  type LayoutUndo,
} from './layout-undo.js'

const undo = (): LayoutUndo => ({
  formatVersion: 1,
  target: 'file',
  projectId: null,
  createdAt: '2026-11-09T00:00:00.000Z',
  tables: {
    a: { before: { x: 0, y: 0 }, after: { x: 100, y: 0 } },
    b: { before: { x: 5, y: 5 }, after: { x: 200, y: 0 } },
    c: { before: { x: 9, y: 9 }, after: { x: 300, y: 0 } },
  },
})

describe('revertPlan', () => {
  it('지금 좌표가 after 와 같은 테이블만 before 로 돌려 보내고, 다르거나 없는 것은 건너뛴다', () => {
    const current = new Map([
      ['a', { x: 100, y: 0 }],
      ['b', { x: 201, y: 0 }], // 그 사이 누가 옮겼다
      // c 는 지워졌다
    ])
    const plan = revertPlan(undo(), current)
    expect([...plan.restore]).toEqual([['a', { x: 0, y: 0 }]])
    expect(plan.skipped).toEqual(['b', 'c'])
  })
})

describe('layout-undo 파일', () => {
  it('쓰고 읽고 지운다 — 없으면 null, 임시 파일을 남기지 않는다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'erdd-layout-undo-'))
    expect(await readLayoutUndo(dir)).toBeNull()
    await writeLayoutUndo(dir, undo())
    expect(await readLayoutUndo(dir)).toEqual(undo())
    expect(JSON.parse(await readFile(join(dir, LAYOUT_UNDO_FILE), 'utf8')).target).toBe('file')
    expect(await readdir(join(dir, '.erdd/local'))).toEqual(['layout-undo.json'])
    await removeLayoutUndo(dir)
    await removeLayoutUndo(dir) // 이미 없어도 성공
    expect(await readLayoutUndo(dir)).toBeNull()
  })

  it('형식이 깨진 파일은 VALIDATION 으로 알린다 — 조용히 「되돌릴 것 없음」으로 삼키지 않는다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'erdd-layout-undo-'))
    await writeLayoutUndo(dir, { ...undo(), target: 'nope' } as unknown as LayoutUndo)
    await expect(readLayoutUndo(dir)).rejects.toMatchObject({ code: 'VALIDATION' })
  })
})
