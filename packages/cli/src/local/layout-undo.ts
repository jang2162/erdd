import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { PositionSchema, type Position } from '@erdd/core'
import { STATE_DIR } from '../config.js'
import { CliError } from '../output.js'

/**
 * `erdd layout` 의 직전 좌표. 적용할 때마다 **하나를 덮어쓴다** — 되돌리기는 한 단계뿐이다.
 * 이 체크아웃만의 상태라 `.erdd/local/`(gitignore)에 둔다.
 */
export const LAYOUT_UNDO_FILE = `${STATE_DIR}/layout-undo.json`

const LayoutUndoSchema = z.strictObject({
  formatVersion: z.literal(1),
  target: z.enum(['server', 'file']),
  projectId: z.string().nullable(),
  createdAt: z.string(),
  tables: z.record(z.string(), z.strictObject({ before: PositionSchema, after: PositionSchema })),
})
export type LayoutUndo = z.infer<typeof LayoutUndoSchema>

export async function readLayoutUndo(cwd: string): Promise<LayoutUndo | null> {
  let raw: string
  try {
    raw = await readFile(join(cwd, LAYOUT_UNDO_FILE), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    parsed = undefined
  }
  const r = LayoutUndoSchema.safeParse(parsed)
  if (!r.success) {
    throw new CliError(
      'VALIDATION',
      `${LAYOUT_UNDO_FILE} 의 형식이 올바르지 않습니다 — 되돌릴 수 없으면 이 파일을 삭제하세요`,
    )
  }
  return r.data
}

/** 임시 파일에 쓰고 `rename` 한다 — 쓰다 죽어도 반쪽 파일이 남지 않는다. */
export async function writeLayoutUndo(cwd: string, u: LayoutUndo): Promise<void> {
  const abs = join(cwd, LAYOUT_UNDO_FILE)
  await mkdir(dirname(abs), { recursive: true })
  const tmp = `${abs}.tmp`
  await writeFile(tmp, `${JSON.stringify(u, null, 2)}\n`, 'utf8')
  await rename(tmp, abs)
}

/** 이미 없는 것은 성공으로 본다. */
export async function removeLayoutUndo(cwd: string): Promise<void> {
  try {
    await rm(join(cwd, LAYOUT_UNDO_FILE))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
}

/**
 * 되돌릴 좌표. **지금 좌표가 이번에 넣은 좌표(`after`)와 같은 테이블만** 돌려 보낸다 — 그 사이 누가
 * 옮긴 테이블과 지워진 테이블은 건너뛰고 센다. 남의 편집을 덮지 않기 위해서다.
 */
export function revertPlan(
  u: LayoutUndo,
  current: ReadonlyMap<string, Position>,
): { restore: Map<string, Position>; skipped: string[] } {
  const restore = new Map<string, Position>()
  const skipped: string[] = []
  for (const id of Object.keys(u.tables).sort()) {
    const { before, after } = u.tables[id]!
    const cur = current.get(id)
    if (cur === undefined || cur.x !== after.x || cur.y !== after.y) skipped.push(id)
    else restore.set(id, { ...before })
  }
  return { restore, skipped }
}
