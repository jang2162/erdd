import { describe, expect, it } from 'vitest'
import { applyOps, diffModels, invertOps, type Op } from '@erdd/core'
import { buildSampleModel } from '@erdd/core/src/testing/fixtures.js'
import { describeOps, rebaseOps } from './rebase-ops.js'
import { removeTable, updateTable } from './model-edits.js'

const base = buildSampleModel()

describe('rebaseOps', () => {
  it('아무도 바꾸지 않았으면 그대로다', () => {
    const next = removeTable(base, 't1')
    const r = rebaseOps(base, diffModels(base, next))
    expect(r.model).toEqual(next)
    expect(r.skipped).toEqual([])
    expect(rebaseOps(next, invertOps(r.ops)).model).toEqual(base)
  })

  it('남이 바꾼 속성만 건너뛴다', () => {
    const ops = diffModels(
      base,
      updateTable(base, 't1', { logicalName: '내 이름', physicalName: 'MINE' }),
    )
    const now = updateTable(base, 't1', { logicalName: '남의 이름' })
    const r = rebaseOps(now, ops)
    expect(r.model.tables.t1).toMatchObject({ logicalName: '남의 이름', physicalName: 'MINE' })
    expect(r.skipped).toHaveLength(1)
    expect(Object.keys((r.skipped[0] as Extract<Op, { action: 'update' }>).changes)).toEqual([
      'logicalName',
    ])
  })

  it('이미 같은 값이면 할 일도 건너뛴 것도 없다', () => {
    const next = updateTable(base, 't1', { logicalName: '같은 이름' })
    expect(rebaseOps(next, diffModels(base, next))).toMatchObject({ ops: [], skipped: [] })
  })

  it('도메인을 정하는 수정은 타입과 갈라지지 않는다', () => {
    const [id, column] = Object.entries(base.columns)[0]!
    const op: Op = {
      action: 'update',
      entity: 'column',
      entityId: id,
      changes: {
        domainId: { from: column.domainId, to: null },
        type: { from: column.type, to: 'TEXT' },
        nullable: { from: column.nullable, to: !column.nullable },
      },
    }
    const now = applyOps(base, [{ ...op, changes: { type: { from: column.type, to: 'DATE' } } }])
    const r = rebaseOps(now, [op])
    expect(r.model).toEqual(now)
    expect(r.skipped).toHaveLength(1)
  })

  it('지우려던 테이블에 남이 컬럼을 더했으면 반쪽만 지우지 않는다', () => {
    const ops = diffModels(base, removeTable(base, 't1'))
    const model = Object.values(base.columns).find((c) => c.tableId === 't1')!
    const now = { ...base, columns: { ...base.columns, cx: { ...model, id: 'cx' } } }
    const r = rebaseOps(now, ops)
    expect(r.ops).toEqual([])
    expect(r.model).toBe(now)
    expect(r.skipped).toHaveLength(ops.length)
  })
})

describe('describeOps', () => {
  it('어느 것의 무엇을 무엇으로 바꾸려 했는지 적는다', () => {
    const ops = diffModels(base, updateTable(base, 't1', { logicalName: '친 글' }))
    expect(describeOps(base, ops)).toMatch(/^테이블 ‘.+’ 논리명: 친 글$/)
  })

  it('지금 모델에서 사라진 것도 적고, 많으면 다섯 줄로 줄인다', () => {
    const gone = removeTable(base, 't1')
    const ops = diffModels(base, updateTable(base, 't1', { logicalName: '친 글' }))
    expect(describeOps(gone, ops)).toContain('친 글')
    expect(
      describeOps(base, diffModels(base, removeTable(base, 't1'))).split('\n').length,
    ).toBeLessThanOrEqual(6)
  })
})
