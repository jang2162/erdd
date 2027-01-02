// npm 에 공개한 @erdd/cli 버전들을 서버 하나에 붙여 돌리고 결과를 JSON 으로 남긴다.
//
//   node scripts/published-cli.mjs --base http://127.0.0.1:3000 --admin <사용자 이름이나 이메일>:<비밀번호> --out result.json
//   node scripts/published-cli.mjs --compare scripts/published-cli.baseline.json result.json
//
// 옛 CLI 는 지금 서버에서도 못 하는 일이 있을 수 있다. 그래서 성공·실패를 정해 두지 않고, 앞 버전의 서버에서 낸 결과와
// 비교해 달라진 것만 본다. 기준은 published-cli.baseline.json 이다. 서버에 조직·사용자·프로젝트를 만들므로 버리는 DB 에서만 쓴다.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs, promisify } from 'node:util'

const VERSIONS = ['0.4.0', '0.5.0', '0.6.0', '0.7.0', '0.8.0', '0.8.1', '0.9.0']
const run = promisify(execFile)
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: 'string', default: 'http://127.0.0.1:3000' },
    admin: { type: 'string' },
    out: { type: 'string' },
    versions: { type: 'string', default: VERSIONS.join(',') },
    clis: { type: 'string', default: join(tmpdir(), 'erdd-published-cli') },
    compare: { type: 'boolean', default: false },
  },
})

if (opt.compare) {
  const [before, after] = positionals.map((f) => JSON.parse(readFileSync(f, 'utf8')))
  let steps = 0
  const diffs = []
  for (const [version, list] of Object.entries(before)) {
    list.forEach((step, i) => {
      steps += 1
      if (JSON.stringify(step) !== JSON.stringify(after[version]?.[i]))
        diffs.push({ version, before: step, after: after[version]?.[i] })
    })
  }
  console.log(JSON.stringify(diffs, null, 2))
  console.log(`${Object.keys(before).length}개 버전, ${steps}단계, 다른 것 ${diffs.length}`)
  process.exit(diffs.length === 0 ? 0 : 1)
}

const base = opt.base.replace(/\/$/, '')
async function trpc(session, path, input, type = 'POST') {
  const res = await fetch(
    type === 'GET'
      ? `${base}/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`
      : `${base}/trpc/${path}`,
    {
      method: type,
      headers: { 'content-type': 'application/json', ...(session ? { cookie: session } : {}) },
      ...(type === 'GET' ? {} : { body: JSON.stringify(input) }),
    },
  )
  const body = await res.json()
  if (body.error) throw new Error(`${path}: ${body.error.message}`)
  return { data: body.result.data }
}
/** 로그인해 세션 쿠키를 `이름=값` 으로 돌려준다. */
async function signIn(login, password) {
  const res = await fetch(`${base}/api/auth/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login, password }),
  })
  if (!res.ok) throw new Error(`sign-in: ${await res.text()}`)
  const cookie = res.headers.getSetCookie().find((c) => c.includes('.session_token='))
  return cookie.split(';')[0]
}

const [adminEmail, adminPassword] = opt.admin.split(/:(.*)/)
const admin = await signIn(adminEmail, adminPassword)
async function user(email) {
  const password = 'river-stone-42'
  const { data } = await trpc(admin, 'admin.users.invite', { email, role: 'user' })
  await trpc(null, 'invitation.accept', { token: data.token, name: email, password })
  const session = await signIn(email, password)
  const token = (await trpc(session, 'auth.tokens.create', { name: 'cli' })).data.token
  return { email, session, token }
}

const DDL = `CREATE TABLE member (id BIGINT PRIMARY KEY, name VARCHAR(100) NOT NULL);
CREATE TABLE orders (id BIGINT PRIMARY KEY, member_id BIGINT NOT NULL REFERENCES member (id));
`

async function scenario(version, run36) {
  const bin = join(opt.clis, version, 'node_modules/.bin/erdd')
  if (!existsSync(bin)) {
    const dir = join(opt.clis, version)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), '{"private":true}')
    await run('npm', ['i', '--silent', '--no-audit', '--no-fund', `@erdd/cli@${version}`, 'tsx'], {
      cwd: dir,
    })
  }
  const tag = `${version.replaceAll('.', '')}-${run36}`
  const owner = await user(`owner-${tag}@t.dev`)
  const editor = await user(`editor-${tag}@t.dev`)
  const viewer = await user(`viewer-${tag}@t.dev`)
  const outsider = await user(`outsider-${tag}@t.dev`)
  const org = (await trpc(owner.session, 'org.create', { name: `팀 ${tag}` })).data
  const project = (
    await trpc(owner.session, 'project.create', {
      orgId: org.id,
      name: '커머스',
      dialects: ['postgresql'],
    })
  ).data
  for (const [u, role] of [
    [editor, 'editor'],
    [viewer, 'viewer'],
  ]) {
    const m = (
      await trpc(owner.session, 'org.members.add', {
        orgId: org.id,
        email: u.email,
        role: 'member',
      })
    ).data
    await trpc(owner.session, 'project.members.add', {
      projectId: project.id,
      memberId: m.id,
      role,
    })
  }
  const library = (
    await trpc(owner.session, 'resource.library.create', {
      scope: 'org',
      orgId: org.id,
      name: '조직 사전',
    })
  ).data
  await trpc(owner.session, 'resource.items.create', {
    libraryId: library.id,
    kind: 'word',
    payload: { logicalName: '상품', abbreviation: 'PRD', englishName: null, description: null },
  })

  const steps = []
  const clean = (text) =>
    text
      .replaceAll(tag, '<tag>')
      .replaceAll(base, '<base>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
      .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '<time>')
      .replace(/(\/private)?\/(var|tmp)\/[^\s'"]+/g, '<path>')
      .replace(/erdd_pat_[\w-]+/g, '<token>')
  const cli = (cwd, name, args) =>
    run(bin, args, { cwd, timeout: 60_000, env: { ...process.env, ERDD_TOKEN: '', CI: '1' } })
      .then(
        (r) => ({ code: 0, ...r }),
        (e) => ({ code: e.code, stdout: e.stdout ?? '', stderr: e.stderr ?? '' }),
      )
      .then(({ code, stdout, stderr }) => {
        steps.push({ name, code, stdout: clean(stdout), stderr: clean(stderr) })
        return stdout
      })
  const dir = () => mkdtempSync(join(tmpdir(), `erdd-${version}-`))
  const connect = (u) => ['init', '--server', base, '--token', u.token, '--project', project.id]

  const work = dir()
  writeFileSync(join(work, 'in.sql'), DDL)
  await cli(work, 'init', [...connect(owner), '--json'])
  await cli(work, 'pull', ['pull', '--yes', '--json'])
  await cli(work, 'import', ['import', 'in.sql', '--yes'])
  await cli(work, 'diff', ['diff'])
  await cli(work, 'push', ['push', '--yes', '-m', '첫 반영', '--json'])
  await cli(work, 'status', ['status'])
  await cli(work, 'pull again', ['pull', '--yes', '--json'])
  await cli(work, 'export', ['export', '--format', 'ddl'])
  await cli(work, 'dict list', ['dict', 'list'])
  await cli(work, 'dict pull', ['dict', 'pull', '--library', '조직 사전', '--yes', '--json'])
  await cli(work, 'push dict', ['push', '--yes', '--json'])
  await cli(work, 'layout', ['layout', '--strategy', 'tb', '--yes', '--json'])
  await cli(work, 'library list', ['library', 'list'])
  await cli(work, 'library export', ['library', 'export', '조직 사전', '-o', 'lib.yaml'])
  await cli(work, 'library import', [
    ...['library', 'import', 'lib.yaml', '--create', '복사본', '--scope', 'org'],
    ...['--org', org.id, '--yes', '--json'],
  ])
  // 편집자가 단어를 하나 더해 올린다 — 조직 라이브러리에 쓸 권한이 없어 승격 요청이 된다.
  await trpc(owner.session, 'model.mutate', {
    projectId: project.id,
    ops: ['w', 'x'].map((c, i) => {
      const id = crypto.randomUUID()
      const data = {
        ...{ id, logicalName: `단어${c}`, abbreviation: `W${i}`, englishName: null },
        ...{ description: null, origin: null },
      }
      return { action: 'create', entity: 'word', entityId: id, data }
    }),
  })
  const ed = dir()
  await cli(ed, 'editor init', [...connect(editor), '--json'])
  await cli(ed, 'editor pull', ['pull', '--yes', '--json'])
  await cli(ed, 'dict push (요청)', [
    ...['dict', 'push', '--library', '조직 사전', '--name', '단어w'],
    ...['-m', '올려 주세요', '--yes', '--json'],
  ])
  await cli(ed, 'dict requests', ['dict', 'requests'])
  await cli(work, 'owner pull', ['pull', '--yes', '--json'])
  await cli(work, 'dict push (승격)', [
    ...['dict', 'push', '--library', '조직 사전', '--name', '단어x', '--yes', '--json'],
  ])
  const vi = dir()
  writeFileSync(join(vi, 'in.sql'), 'CREATE TABLE denied (id BIGINT PRIMARY KEY);\n')
  await cli(vi, 'viewer init', [...connect(viewer), '--json'])
  await cli(vi, 'viewer pull', ['pull', '--yes', '--json'])
  await cli(vi, 'viewer import', ['import', 'in.sql', '--yes'])
  await cli(vi, 'viewer push (거절)', ['push', '--yes', '--json'])
  const out = dir()
  await cli(out, 'outsider init', [...connect(outsider), '--json'])
  await cli(out, 'outsider pull (거절)', ['pull', '--yes', '--json'])
  const bad = dir()
  await cli(bad, 'bad token', [
    'init',
    '--server',
    base,
    '--token',
    'erdd_pat_x',
    '--project',
    project.id,
    '--json',
  ])
  await cli(dir(), 'init --create', [
    ...['init', '--create', '--server', base, '--token', owner.token, '--org', org.id],
    ...['--name', '새 프로젝트', '--yes', '--json'],
  ])
  return steps
}

const run36 = Date.now().toString(36)
const versions = opt.versions.split(',')
const results = await Promise.all(versions.map((v) => scenario(v, run36)))
const report = Object.fromEntries(versions.map((v, i) => [v, results[i]]))
if (opt.out) writeFileSync(opt.out, JSON.stringify(report, null, 1))
for (const [v, steps] of Object.entries(report)) {
  console.log(v, `${steps.filter((s) => s.code === 0).length}/${steps.length}`)
  for (const s of steps.filter((x) => x.code !== 0))
    console.log(
      `   ${s.name}: ${s.code} ${(s.stderr || s.stdout).trim().split('\n').at(-1).slice(0, 160)}`,
    )
}
