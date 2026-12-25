import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import {
  DIALECTS,
  TableOptionsSchema,
  TREE_ROOT,
  type Dialect,
  type FileTree,
  type NamingRules,
  type TableOptions,
} from '@erdd/core'
import { subscriptionPath } from './commands/dict-file.js'
import { CliError, note } from './output.js'

export type ErddConfig = {
  /** 로컬 전용 프로젝트에는 없다. 서버가 필요한 명령은 requireConnection 을 지난다. */
  serverUrl: string | null
  projectId: string | null
  dialects: Dialect[]
  namingRules: NamingRules
  /**
   * 프로젝트 수준 테이블 옵션(방언 4키).
   *
   * ⚠️ **연결된 프로젝트에서는 서버 값의 거울이다** — `sync-down`(=`pull`)이 서버 값으로 config
   * 를 통째로 덮어쓰고, `push` 는 모델만 보내므로 로컬에서 고쳐도 올라가지 않는다.
   * `namingRules` 도 같은 성질이다.
   */
  tableOptions: TableOptions
  /**
   * 구독한 공용 사전(`erdd dict pull` 이 인자 없이 받는 목록). 순서 = 처리 순서.
   * ⚠️ **config 를 다시 쓰는 모든 자리가 이 값을 보존해야 한다** — pull(`syncDown`)이 서버 값으로
   * config 를 새로 만들 때 빠뜨리면 pull 할 때마다 구독이 사라진다. 필수 필드로 둔 것이 그 가드다.
   */
  dictionaries: DictionaryRef[]
}
/** `file` 이 있으면 그 배포 파일에서 받는다(프로젝트 루트 기준 POSIX 상대 경로 — `erdd dict pull --file`). */
export type DictionaryRef = { id: string; name: string; file?: string }
export type SyncState = { revisionSeq: number; pulledAt: string }

// 정의는 core 에 있다(웹도 같은 값을 쓴다). 여기서는 CLI 안에서 짧게 쓰기 위해 넘겨만 준다.
export { LOCAL_PROJECT_ID } from '@erdd/core'

/**
 * ERDD 소유물은 전부 `.erdd/` 하나에 있다 — `config.yaml`·`model/`(core `TREE_ROOT`)·`lib/`(사전 배포
 * 파일 권장 자리)은 커밋하고 `local/`(이 체크아웃만의 상태)만 gitignore 한다.
 */
export const CONFIG_FILE = '.erdd/config.yaml'
export const STATE_DIR = '.erdd/local'

const isRec = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

async function readJsonIfExists(path: string): Promise<unknown | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

export async function readConfig(cwd: string): Promise<ErddConfig> {
  let raw: string
  try {
    raw = await readFile(join(cwd, CONFIG_FILE), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new CliError('NO_CONFIG', `${CONFIG_FILE}이 없습니다. erdd init을 먼저 실행하세요`)
    }
    throw err
  }
  // 경고는 편의 기능이다 — `.gitignore` 를 못 읽어도(디렉터리·권한) config 를 읽는 명령을 막지 않는다.
  warnWholeErddIgnore(cwd, await readGitignore(cwd).catch(() => ''))
  const parsed: unknown = parseYaml(raw)
  if (!isRec(parsed)) throw new CliError('VALIDATION', `${CONFIG_FILE}의 최상위가 객체가 아닙니다`)
  const {
    serverUrl,
    projectId,
    dialects,
    namingRules,
    tableOptions,
    dictionaries: rawDicts,
  } = parsed
  const hasServer = typeof serverUrl === 'string'
  const hasProject = typeof projectId === 'string'
  // 둘 다 없으면 로컬 전용이다. **하나만 있는 것은 오타로 본다** — 삼키면 사용자는 서버에 붙은
  // 줄 알고 편집하다 push 할 때가 되어서야 연결이 없다는 것을 안다.
  if (hasServer !== hasProject) {
    throw new CliError(
      'VALIDATION',
      `${CONFIG_FILE}에 serverUrl과 projectId는 함께 있어야 합니다(둘 다 없으면 로컬 전용입니다)`,
    )
  }
  if (
    !Array.isArray(dialects) ||
    dialects.length === 0 ||
    !dialects.every((d): d is Dialect => (DIALECTS as readonly string[]).includes(d as string))
  ) {
    throw new CliError('VALIDATION', `${CONFIG_FILE}의 dialects가 올바르지 않습니다`)
  }
  if (
    !isRec(namingRules) ||
    typeof namingRules['case'] !== 'string' ||
    typeof namingRules['separator'] !== 'string' ||
    typeof namingRules['maxLengthBytes'] !== 'number'
  ) {
    throw new CliError('VALIDATION', `${CONFIG_FILE}의 namingRules가 올바르지 않습니다`)
  }
  // 옛 config 에는 이 키가 없다. 필수로 요구하면 기존 사용자의 pull 이 깨지므로 **누락만**
  // 기본값으로 채운다. ⚠️ 잘못 적은 값은 삼키지 않는다 — 조용히 '_' 로 돌면 erdd validate 의
  // 결과가 웹의 「모델 검사」와 갈리고, 사용자는 자기가 적은 값이 무시된 줄 모른다.
  const ls = namingRules['logicalSeparator']
  if (ls !== undefined && ls !== '' && ls !== '_') {
    throw new CliError(
      'VALIDATION',
      `${CONFIG_FILE}의 namingRules.logicalSeparator 는 "_" 또는 "" 여야 합니다`,
    )
  }
  const logicalSeparator = ls === '' ? ('' as const) : ('_' as const)
  // 템플릿은 임의 문자열이라 「잘못 적은 값」이 없다 — logicalSeparator 와 달리 검증하지 않고
  // 누락만 빈 문자열로 채운다(빈 문자열 = 템플릿을 쓰지 않음).
  const tpl = namingRules['tablePhysicalTemplate']
  const tablePhysicalTemplate = typeof tpl === 'string' ? tpl : ''
  const ltpl = namingRules['tableLogicalTemplate']
  const tableLogicalTemplate = typeof ltpl === 'string' ? ltpl : ''
  // 테이블 옵션도 템플릿과 같은 정책이다 — 방언별 자유 문자열이라 「잘못 적은 값」이 없고,
  // 필수로 요구하면 옛 사용자의 pull 이 깨진다. 읽기 스키마가 **누락된 키만** 채운다.
  const parsedOptions = TableOptionsSchema.safeParse(isRec(tableOptions) ? tableOptions : {})
  if (!parsedOptions.success) {
    throw new CliError('VALIDATION', `${CONFIG_FILE}의 tableOptions 는 방언별 문자열이어야 합니다`)
  }
  // 옛 config 에는 없다 — 누락만 빈 목록으로 읽는다. 값 없는 키(`dictionaries:` = null)도 빈 목록이다
  // — 구독을 다 지우며 키만 남긴 것이라 모호함이 없다. 잘못 적은 값은 삼키지 않는다 — 조용히 빈
  // 구독으로 돌면 사용자는 인자 없는 dict pull 이 왜 아무것도 받지 않는지 모른다.
  if (
    rawDicts != null &&
    (!Array.isArray(rawDicts) ||
      !rawDicts.every(
        (d) =>
          isRec(d) &&
          typeof d['id'] === 'string' &&
          typeof d['name'] === 'string' &&
          (d['file'] === undefined || typeof d['file'] === 'string'),
      ))
  ) {
    throw new CliError(
      'VALIDATION',
      `${CONFIG_FILE}의 dictionaries는 {id, name, file?} 목록이어야 합니다`,
    )
  }
  const dictionaries = ((rawDicts ?? []) as DictionaryRef[]).map((d) =>
    d.file === undefined ? { id: d.id, name: d.name } : { id: d.id, name: d.name, file: d.file },
  )
  // dict pull --file 입구(subscriptionPath)의 규칙은 그 입구를 거칠 때만 적용된다 — 손으로 고친
  // dictionaries[].file 은 인자 없는 dict pull·dict list 가 검사 없이 그대로 읽는다. 여기서
  // 다시 검증해 .erdd/model/ 안·프로젝트 밖 경로를 파일을 읽기 전에 막는다.
  for (const d of dictionaries) {
    if (d.file === undefined) continue
    try {
      subscriptionPath(cwd, d.file)
    } catch (err) {
      const reason = err instanceof CliError ? err.message : String(err)
      throw new CliError(
        'VALIDATION',
        `${CONFIG_FILE}의 dictionaries(${d.id}).file 이 규칙을 어깁니다 — ${reason}`,
      )
    }
  }
  // 같은 사전을 두 번 적으면 dict pull 이 그 사전을 두 번 처리한다 — 어느 줄이 맞는지 고를 수 없다.
  const dup = dictionaries.find((d, i) => dictionaries.findIndex((e) => e.id === d.id) !== i)
  if (dup !== undefined) {
    throw new CliError(
      'VALIDATION',
      `${CONFIG_FILE}의 dictionaries에 같은 사전(${dup.id})이 두 번 있습니다`,
    )
  }
  return {
    serverUrl: hasServer ? serverUrl : null,
    projectId: hasProject ? projectId : null,
    dialects,
    namingRules: {
      ...(namingRules as unknown as NamingRules),
      logicalSeparator,
      tablePhysicalTemplate,
      tableLogicalTemplate,
    },
    tableOptions: parsedOptions.data,
    dictionaries,
  }
}

export async function writeConfig(cwd: string, config: ErddConfig): Promise<void> {
  // 빈 구독은 쓰지 않는다 — 사전을 쓰지 않는 프로젝트의 config 에 빈 키가 생겨 diff 가 시끄러워진다.
  const { dictionaries, ...rest } = config
  const out = dictionaries.length > 0 ? { ...rest, dictionaries } : rest
  await mkdir(join(cwd, dirname(CONFIG_FILE)), { recursive: true })
  await writeFile(join(cwd, CONFIG_FILE), stringifyYaml(out), 'utf8')
}

export async function readSync(cwd: string): Promise<SyncState | null> {
  const v = await readJsonIfExists(join(cwd, STATE_DIR, 'sync.json'))
  return v === null ? null : (v as SyncState)
}

export async function writeSync(cwd: string, state: SyncState): Promise<void> {
  await mkdir(join(cwd, STATE_DIR), { recursive: true })
  await writeFile(join(cwd, STATE_DIR, 'sync.json'), `${JSON.stringify(state, null, 2)}\n`, 'utf8')
}

export async function readBase(cwd: string): Promise<FileTree | null> {
  const v = await readJsonIfExists(join(cwd, STATE_DIR, 'base.json'))
  return v === null ? null : (v as FileTree)
}

export async function writeBase(cwd: string, tree: FileTree): Promise<void> {
  await mkdir(join(cwd, STATE_DIR), { recursive: true })
  await writeFile(join(cwd, STATE_DIR, 'base.json'), `${JSON.stringify(tree, null, 2)}\n`, 'utf8')
}

export async function resolveToken(cwd: string): Promise<string | null> {
  const fromEnv = process.env['ERDD_TOKEN']
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv
  const v = await readJsonIfExists(join(cwd, STATE_DIR, 'credentials.json'))
  if (isRec(v) && typeof v['token'] === 'string') return v['token']
  return null
}

export async function writeToken(cwd: string, token: string): Promise<void> {
  await mkdir(join(cwd, STATE_DIR), { recursive: true })
  const path = join(cwd, STATE_DIR, 'credentials.json')
  await writeFile(path, `${JSON.stringify({ token }, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  })
  // writeFile의 mode는 파일 생성 시에만 적용된다 — 이미 있는 파일의 권한이 넓어져 있으면
  // 그대로 남아 평문 토큰이 노출된다. 매번 명시적으로 좁힌다.
  await chmod(path, 0o600)
}

/** `.erdd/config.yaml`·`.erdd/model/` 까지 가리는 `.gitignore` 줄. */
const WHOLE_ERDD_LINES = new Set([
  '.erdd',
  '.erdd/',
  '/.erdd',
  '/.erdd/',
  '.erdd/*',
  '.erdd/**',
  '/.erdd/*',
  '/.erdd/**',
  '**/.erdd',
  '**/.erdd/',
])

/**
 * `.gitignore` 내용에서 `.erdd` 전체를 가리는 첫 줄을 찾는다. 없으면 null.
 *
 * 끝 공백만 벗긴다 — git 은 앞 공백을 패턴의 일부로 보므로 `  .erdd/` 는 아무것도 가리지 않는다.
 */
export function wholeErddIgnoreLine(raw: string): string | null {
  for (const line of raw.split('\n')) {
    const pattern = line.trimEnd()
    if (WHOLE_ERDD_LINES.has(pattern)) return pattern
  }
  return null
}

/** 이 프로세스에서 이미 경고한 프로젝트 디렉터리 — serve 의 config 재읽기·init 의 두 경로가 되풀이하지 않게. */
const warnedIgnore = new Set<string>()

/**
 * ⚠️ `.erdd` 전체를 가리는 줄이 남으면 커밋해야 할 `.erdd/config.yaml`·`.erdd/model/` 이 git 에서 조용히
 * 빠진다. 손으로 옮긴 프로젝트는 `init` 을 다시 돌리지 않으므로 config 를 읽는 모든 명령이 알린다.
 * 사용자가 쓴 줄이라 고치거나 지우지 않는다. stderr 라 `--json` 출력을 깨지 않는다.
 */
function warnWholeErddIgnore(cwd: string, raw: string): void {
  if (warnedIgnore.has(cwd)) return
  const whole = wholeErddIgnoreLine(raw)
  if (whole === null) return
  warnedIgnore.add(cwd)
  note(
    `경고: .gitignore 의 '${whole}' 줄이 .erdd/ 를 통째로 가려 ${CONFIG_FILE} 과 ${TREE_ROOT}/ 이 커밋에서 빠집니다. ` +
      `그 줄을 삭제하세요 — 가려야 할 것은 ${STATE_DIR}/ 뿐입니다`,
  )
}

async function readGitignore(cwd: string): Promise<string> {
  try {
    return await readFile(join(cwd, '.gitignore'), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    return ''
  }
}

/** `.erdd/local/` 을 `.gitignore` 에 한 번만 추가한다. 기존 내용은 건드리지 않는다. */
export async function ensureGitignore(cwd: string): Promise<void> {
  const path = join(cwd, '.gitignore')
  const raw = await readGitignore(cwd)
  warnWholeErddIgnore(cwd, raw)
  if (raw.split('\n').some((line) => line.trim() === `${STATE_DIR}/`)) return
  const prefix = raw === '' || raw.endsWith('\n') ? raw : `${raw}\n`
  await writeFile(path, `${prefix}${STATE_DIR}/\n`, 'utf8')
}

/**
 * 서버 호출에 필요한 값만 좁힌 모양. requireConnection 을 지난 코드만 만들 수 있다 — buildPlan·
 * syncDown 이 이 타입을 받게 하면, null 이 새어 들어갈 자리 자체가 컴파일에서 막힌다.
 */
export type Connection = { serverUrl: string; projectId: string }

/** 서버가 필요한 명령의 단일 관문. 여기 하나면 pull·push·diff 가 같은 문구로 실패한다. */
export function requireConnection(config: ErddConfig): Connection {
  if (config.serverUrl === null || config.projectId === null) {
    throw new CliError(
      'NO_CONFIG',
      `${CONFIG_FILE}에 연결 설정이 없습니다. erdd init으로 서버에 연결하거나 erdd serve로 로컬에서 여세요`,
    )
  }
  return { serverUrl: config.serverUrl, projectId: config.projectId }
}
