import { describe, expect, it } from 'vitest'
import { resolveLayoutHints } from './layout-hints.js'
import { createEmptyModel, type ProjectModel } from './model.js'

function model(): ProjectModel {
  const m = createEmptyModel()
  const add = (id: string, physicalName: string, groupId: string | null = null) => {
    m.tables[id] = {
      id,
      logicalName: physicalName,
      physicalName,
      comment: null,
      groupId,
      position: { x: 0, y: 0 },
      groupPosition: null,
      custom: {},
    }
  }
  m.tableGroups['gm'] = { id: 'gm', name: '회원', color: '#000', comment: null, alias: '' }
  m.tableGroups['gc'] = { id: 'gc', name: '코드', color: '#000', comment: null, alias: '' }
  add('t-mbr', 'MBR', 'gm')
  add('t-addr', 'MBR_ADDR', 'gm')
  add('t-grade', 'MBR_GRADE', 'gm')
  add('t-ord', 'ORD')
  add('t-item', 'ORD_ITEM')
  add('t-cd', 'CD', 'gc')
  add('t-cdg', 'CD_GRP', 'gc')
  add('t-log', 'LOG')
  return m
}

function ok(raw: unknown, m = model()) {
  const r = resolveLayoutHints(raw, m)
  if (!r.ok) throw new Error(JSON.stringify(r.issues))
  return r.hints
}

function issues(raw: unknown, m = model()) {
  const r = resolveLayoutHints(raw, m)
  if (r.ok) throw new Error('expected issues')
  return r.issues
}

describe('resolveLayoutHints', () => {
  it('물리명과 id 를 모두 받는다', () => {
    const h = ok({ clusters: [{ name: '주문', tables: ['ORD', 't-item'] }] })
    expect(h.clusters[0]).toEqual({ name: '주문', tableIds: ['t-ord', 't-item'] })
  })

  it('없는 테이블·두 묶음에 든 테이블·알 수 없는 키를 전부 모아 낸다', () => {
    const got = issues({
      clusters: [
        { name: 'a', tables: ['ORD', 'NOPE'] },
        { name: 'b', tables: ['LOG', 'ORD'], colour: 'red' },
      ],
      extra: 1,
    })
    expect(got.length).toBeGreaterThanOrEqual(4)
    const paths = got.map((i) => i.path)
    expect(paths).toContain('clusters[0].tables[1]') // NOPE
    expect(paths).toContain('clusters[1].tables[1]') // ORD 중복
    expect(paths).toContain('clusters[1].colour')
    expect(paths).toContain('extra')
    expect(got.find((i) => i.path === 'clusters[0].tables[1]')!.message).toContain('NOPE')
    expect(got.find((i) => i.path === 'clusters[1].tables[1]')!.message).toContain('a')
  })

  it('tables 에 문자열이 아닌 원소가 섞여도 나머지 이름 검사를 이어 가 전부 모은다', () => {
    const got = issues({ clusters: [{ tables: ['NOPE', 3, 'ORD'] }, { tables: ['ORD'] }] })
    const paths = got.map((i) => i.path)
    expect(paths).toContain('clusters[0].tables[1]') // 숫자
    expect(paths).toContain('clusters[0].tables[0]') // 없는 테이블
    expect(paths).toContain('clusters[1].tables[0]') // 두 묶음
  })

  it('없는 물리명이 대소문자만 다른 테이블과 맞으면 그 이름을 안내한다', () => {
    const got = issues({ clusters: [{ tables: ['mbr', 'nope'] }] })
    expect(got.find((i) => i.path === 'clusters[0].tables[0]')!.message).toBe(
      '테이블 mbr 이(가) 없습니다 — 대소문자가 다른 MBR 이 있습니다',
    )
    expect(got.find((i) => i.path === 'clusters[0].tables[1]')!.message).toBe(
      '테이블 nope 이(가) 없습니다',
    )
  })

  it('형식 오류(방향 값·빈 tables)도 경로와 함께 낸다', () => {
    const got = issues({ direction: 'UP', clusters: [{ tables: [] }] })
    const paths = got.map((i) => i.path)
    expect(paths).toContain('direction')
    expect(paths).toContain('clusters[0].tables')
  })

  it('그룹 멤버 일부만 적으면 나머지를 그 묶음으로 끌어오고 pulled 에 적는다', () => {
    const h = ok({ clusters: [{ name: '앞', tables: ['ORD'] }, { tables: ['MBR'] }] })
    expect(h.clusters[1]!.tableIds.sort()).toEqual(['t-addr', 't-grade', 't-mbr'])
    expect(h.pulled).toEqual([
      { groupName: '회원', clusterLabel: '2번째', tables: ['MBR_ADDR', 'MBR_GRADE'] },
    ])
  })

  it('한 그룹이 두 묶음에 갈리면 거절하고 그룹 이름과 갈린 묶음들을 문구에 담는다', () => {
    const got = issues({
      clusters: [
        { name: '가', tables: ['MBR'] },
        { name: '나', tables: ['ORD'] },
        { tables: ['MBR_ADDR'] },
      ],
    })
    expect(got).toHaveLength(1)
    expect(got[0]!.message).toContain('회원')
    expect(got[0]!.message).toContain('가')
    expect(got[0]!.message).toContain('3번째')
    expect(got[0]!.message).not.toContain('나,')
  })

  it('힌트에 없는 테이블과 한 번도 안 적힌 그룹은 「나머지」 묶음 하나로 마지막에 둔다', () => {
    const h = ok({ clusters: [{ name: '회원', tables: ['MBR'] }] })
    expect(h.clusters).toHaveLength(2)
    expect(h.clusters[1]!.name).toBeNull()
    expect(h.clusters[1]!.tableIds.sort()).toEqual(['t-cd', 't-cdg', 't-item', 't-log', 't-ord'])

    const all = ok({
      clusters: [
        { tables: ['MBR', 'ORD', 'ORD_ITEM', 'LOG'] },
        { tables: ['CD'], direction: 'LR' },
      ],
    })
    expect(all.clusters).toHaveLength(2)
    expect(all.clusters[1]).toEqual({ name: null, tableIds: ['t-cd', 't-cdg'], direction: 'LR' })
  })

  it('기본값은 direction TB, flow LR', () => {
    const h = ok({ clusters: [] })
    expect(h.direction).toBe('TB')
    expect(h.flow).toBe('LR')
    expect(ok({ direction: 'LR', flow: 'TB', clusters: [] })).toMatchObject({
      direction: 'LR',
      flow: 'TB',
    })
  })

  it('물리명이 둘 이상 테이블에 겹치면 모호하다고 낸다', () => {
    const m = model()
    m.tables['t-ord2'] = { ...m.tables['t-ord']!, id: 't-ord2' }
    const got = issues({ clusters: [{ tables: ['ORD'] }] }, m)
    expect(got[0]!.path).toBe('clusters[0].tables[0]')
    expect(got[0]!.message).toContain('t-ord')
    expect(got[0]!.message).toContain('t-ord2')
  })
})
