import { gzipSync } from 'node:zlib'
import { mkdtemp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createEmptyModel } from '@erdd/core'
import {
  SNAPSHOTS_DIR,
  SNAPSHOTS_INDEX,
  SnapshotCorruptError,
  deleteSnapshot,
  listSnapshots,
  readSnapshot,
  writeSnapshot,
  type SnapshotRecord,
} from './snapshots.js'

const dir = () => mkdtemp(join(tmpdir(), 'erdd-snap-'))

/** uuidv7 은 앞 48비트가 타임스탬프라 **사전순 = 시간순**이다. A 가 먼저 만들어진 것이다. */
const ID_A = '018f6b0e-1111-7000-8000-000000000001'
const ID_B = '018f6b12-2222-7000-8000-000000000002'

const rec = (id: string, name: string): SnapshotRecord => ({
  id,
  name,
  description: '설명',
  revisionSeq: 42,
  model: createEmptyModel(),
  createdAt: '2026-09-03T05:25:30.000Z',
})

/** 라우터를 거치지 않아야 담을 수 있는 모양을 직접 만든다. */
async function writeRawGz(cwd: string, id: string, body: string): Promise<void> {
  await mkdir(join(cwd, SNAPSHOTS_DIR), { recursive: true })
  await writeFile(join(cwd, SNAPSHOTS_DIR, `${id}.json.gz`), gzipSync(Buffer.from(body, 'utf8')))
}

describe('snapshots', () => {
  it('쓰고 읽으면 그대로 돌아온다 — 파일 하나당 스냅샷 하나', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '1차'))
    expect((await readdir(join(cwd, SNAPSHOTS_DIR))).sort()).toEqual(
      [`${ID_A}.json.gz`, 'index.yaml'].sort(),
    )
    const got = await readSnapshot(cwd, ID_A)
    expect(got).toMatchObject({ id: ID_A, name: '1차', description: '설명', revisionSeq: 42 })
    expect(got!.model).toEqual(createEmptyModel())
  })

  /**
   * 하나당 파일 하나로 두는 이유가 이것이다 — 새 스냅샷이 새 blob 하나만 더하고 기존 blob 을
   * 재사용한다. 단일 파일이면 만들 때마다 전체가 새 blob 이 되어 저장소가 빠르게 부푼다.
   */
  it('스냅샷을 더해도 기존 파일은 다시 쓰이지 않는다', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '1차'))
    const { mtimeMs } = await stat(join(cwd, SNAPSHOTS_DIR, `${ID_A}.json.gz`))
    await writeSnapshot(cwd, rec(ID_B, '2차'))
    expect((await stat(join(cwd, SNAPSHOTS_DIR, `${ID_A}.json.gz`))).mtimeMs).toBe(mtimeMs)
  })

  /**
   * **최신이 위다** — 서버 모드의 `snapshot.list` 가 `orderBy(desc(createdAt))` 이므로 같은
   * 화면이 모드에 따라 뒤집히면 안 된다. uuidv7 은 사전순이 곧 시간순이라 뒤집기만 하면 된다.
   */
  it('목록은 최신이 위다 — 서버 모드와 같은 순서', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '1차'))
    await writeSnapshot(cwd, rec(ID_B, '2차'))
    expect((await listSnapshots(cwd)).map((s) => s.name)).toEqual(['2차', '1차'])
  })

  /**
   * ⚠️ **디렉터리가 진실이고 인덱스는 라벨이다.** 어느 방향으로도 조용히 사라지지 않아야 한다 —
   * 라벨을 잃은 스냅샷도 복원·삭제할 수 있고, 파일 없는 인덱스 항목이 「있다」고 거짓말하지 않는다.
   */
  it('인덱스에 없는 파일도 목록에 뜬다(라벨만 없다)', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '1차'))
    await writeRawGz(cwd, ID_B, JSON.stringify(rec(ID_B, '인덱스에 없음')))

    const list = await listSnapshots(cwd)
    expect(list.map((s) => s.id)).toEqual([ID_B, ID_A])
    expect(list[0]!.name).toContain(ID_B.slice(0, 8))
    // 라벨이 없어도 복원·삭제는 된다.
    expect(await readSnapshot(cwd, ID_B)).toMatchObject({ id: ID_B })
    expect(await deleteSnapshot(cwd, ID_B)).toBe(true)
  })

  it('파일 없는 인덱스 항목은 목록에 뜨지 않는다', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '1차'))
    await writeFile(
      join(cwd, SNAPSHOTS_INDEX),
      [
        'snapshots:',
        `  - id: ${ID_A}`,
        '    name: 1차',
        '    description: 설명',
        '    revisionSeq: 42',
        '    createdAt: 2026-09-03T05:25:30.000Z',
        `  - id: ${ID_B}`,
        '    name: 사라진 것',
        '    description: ""',
        '    revisionSeq: 1',
        '    createdAt: 2026-09-03T05:25:30.000Z',
        '',
      ].join('\n'),
      'utf8',
    )

    expect((await listSnapshots(cwd)).map((s) => s.id)).toEqual([ID_A])
    expect(await readSnapshot(cwd, ID_B)).toBeNull()
  })

  /** 인덱스가 깨져도 목록이 통째로 죽으면 안 된다 — 라벨만 잃는다. */
  it('인덱스가 깨져도 파일 목록은 살아 있다', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '1차'))
    await writeFile(join(cwd, SNAPSHOTS_INDEX), ': : 깨진 YAML :', 'utf8')
    expect((await listSnapshots(cwd)).map((s) => s.id)).toEqual([ID_A])
  })

  /**
   * 🔥 **표시용 대체 라벨(`(이름 없음) …`)이 파일에 기록되면 안 된다.** 인덱스가 한 번 읽히지
   * 않은 순간 — 머지 충돌 마커가 남은 `index.yaml` 은 **스냅샷을 커밋 대상으로 만들면서 생긴
   * 정상 동선이다** — 다음 쓰기가 모든 스냅샷의 이름·설명·시각을 영구 치환한다. `.gz` 는 살아
   * 있어도 사용자가 쓴 라벨은 git 에서 되살리는 것 말고 복구 수단이 없다.
   */
  it('인덱스가 깨진 채로 스냅샷을 더해도 옛 라벨을 파괴하지 않는다', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '아주 중요한 1차 정리'))
    // 실제 머지 충돌의 모양 — **양쪽 내용이 그대로 남고** 마커 때문에 YAML 이 아니게 된다.
    await writeFile(
      join(cwd, SNAPSHOTS_INDEX),
      [
        '<<<<<<< HEAD',
        'snapshots:',
        `  - id: ${ID_A}`,
        '    name: 아주 중요한 1차 정리',
        '=======',
        'snapshots: []',
        '>>>>>>> other',
        '',
      ].join('\n'),
      'utf8',
    )

    await writeSnapshot(cwd, rec(ID_B, '2차'))

    // 새 인덱스에 대체 라벨이 들어가 있으면 안 된다.
    const written = await readFile(join(cwd, SNAPSHOTS_INDEX), 'utf8')
    expect(written).not.toContain('이름 없음')
    expect(written).toContain('2차')
    // 그리고 깨진 원본은 **지우지 않고 옮겨 둔다** — 사용자가 쓴 이름이 든 유일한 사본이다.
    const backups = (await readdir(join(cwd, SNAPSHOTS_DIR))).filter((n) =>
      n.startsWith('index.corrupt-'),
    )
    expect(backups).toHaveLength(1)
    expect(await readFile(join(cwd, SNAPSHOTS_DIR, backups[0]!), 'utf8')).toContain(
      '아주 중요한 1차 정리',
    )
  })

  /**
   * 🔥 **`snapshots.ts` 의 기존 방어를 새 포맷으로 이식한 것이다.** 반쪽짜리 `model` 을 그대로
   * 복원하면 「유효한 빈 모델」이 되어 무결성 검사를 통과하고, 그 뒤 저장이 사용자의 `.erdd/model/` 을
   * 통째로 비운다. `.gz` 는 사람 눈에 내용이 안 보여 손상을 더 늦게 안다.
   *
   * ⚠️ 「없다」가 아니라 **「깨졌다」**로 알린다 — NOT_FOUND 로 뭉개면 사용자는 파일이 보이는데
   * 없다는 말을 듣고 무엇을 고쳐야 하는지 알 수 없다.
   */
  const BROKEN: [name: string, body: string][] = [
    [
      'model 키가 없다',
      JSON.stringify({ id: ID_B, name: 'x', description: '', revisionSeq: 0, createdAt: 'x' }),
    ],
    ['model 이 빈 객체다', JSON.stringify({ id: ID_B, model: {} })],
    ['필수 컬렉션이 모자란다', JSON.stringify({ id: ID_B, model: { tables: {}, columns: {} } })],
    ['JSON 이 아니다', 'not json'],
  ]

  for (const [label, body] of BROKEN) {
    it(`손상 스냅샷은 깨졌다고 던진다 — ${label}`, async () => {
      const cwd = await dir()
      await writeRawGz(cwd, ID_B, body)
      await expect(readSnapshot(cwd, ID_B)).rejects.toThrow(SnapshotCorruptError)
    })
  }

  it('gzip 이 아닌 파일도 깨진 것으로 본다', async () => {
    const cwd = await dir()
    await mkdir(join(cwd, SNAPSHOTS_DIR), { recursive: true })
    await writeFile(join(cwd, SNAPSHOTS_DIR, `${ID_B}.json.gz`), 'plain text', 'utf8')
    await expect(readSnapshot(cwd, ID_B)).rejects.toThrow(SnapshotCorruptError)
  })

  /** 손상 판정이 정상 경로를 막지 않는다는 증거. 없으면 「빈 모델 전부 거절」로 조여도 초록이다. */
  it('정당하게 비어 있는 스냅샷은 그대로 읽힌다', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '빈 상태'))
    expect((await readSnapshot(cwd, ID_A))!.model).toEqual(createEmptyModel())
  })

  /** ⚠️ 옛 스냅샷에는 나중에 생긴 컬렉션 키가 없다. 반환이 **파싱 결과**여야 보충이 살아 온다. */
  it('옛 모양(누락 컬렉션)은 보충해서 읽는다', async () => {
    const cwd = await dir()
    await writeRawGz(
      cwd,
      ID_B,
      JSON.stringify({
        ...rec(ID_B, '옛 것'),
        model: {
          tables: {},
          columns: {},
          relationships: {},
          indexes: {},
          notes: {},
          tableGroups: {},
          domains: {},
        },
      }),
    )
    const got = await readSnapshot(cwd, ID_B)
    expect(got!.model.words).toEqual({})
    expect(got!.model.terms).toEqual({})
    expect(got!.model.customFields).toEqual({})
  })

  it('삭제는 파일과 인덱스를 함께 지우고, 없던 것은 false 다', async () => {
    const cwd = await dir()
    await writeSnapshot(cwd, rec(ID_A, '1차'))
    expect(await deleteSnapshot(cwd, ID_A)).toBe(true)
    expect(await listSnapshots(cwd)).toEqual([])
    expect(await deleteSnapshot(cwd, ID_A)).toBe(false)
  })

  /**
   * 🔥 **id 가 곧 파일 경로가 된다.** 라우터 입력은 `z.string()`(서버 라우터와 같은 타입이어야
   * 해서 좁힐 수 없다) 이고 이행 경로는 옛 파일의 값을 그대로 넘긴다 — 형식 검사가 없으면
   * `rm` 이 프로젝트 **밖** 파일을 지우고, 읽기는 「없음 vs 손상」으로 갈려 존재 오라클이 된다.
   */
  it('경로가 섞인 id 는 어떤 파일도 건드리지 않는다', async () => {
    const cwd = await dir()
    const outside = join(cwd, 'victim.json.gz')
    await writeFile(outside, gzipSync(Buffer.from('{}', 'utf8')))

    const evil = '../../victim'
    expect(await deleteSnapshot(cwd, evil)).toBe(false)
    expect(await readSnapshot(cwd, evil)).toBeNull()
    // 밖의 파일이 그대로 있어야 한다 — 이것이 요점이다.
    await expect(stat(outside)).resolves.toBeDefined()

    await expect(writeSnapshot(cwd, rec(evil, '악성'))).rejects.toThrow()
  })

  it('스냅샷이 하나도 없으면 빈 목록이다', async () => {
    expect(await listSnapshots(await dir())).toEqual([])
  })

  /**
   * 읽기-수정-쓰기가 겹치면 한쪽이 읽은 목록 위에 다른 쪽이 덮어써 **인덱스 항목 하나가 조용히
   * 사라진다.** 탭 둘이나 빠른 연속 클릭으로 충분히 만들어진다(옛 `updateSnapshots` 의 이유 그대로).
   */
  it('동시에 만든 스냅샷 두 개가 둘 다 인덱스에 남는다', async () => {
    const cwd = await dir()
    await Promise.all([writeSnapshot(cwd, rec(ID_A, '가')), writeSnapshot(cwd, rec(ID_B, '나'))])
    expect((await listSnapshots(cwd)).map((s) => s.name).sort()).toEqual(['가', '나'])
  })
})
