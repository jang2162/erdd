/**
 * 이 앱의 화면을 찍어 `temp/captures/` 에 이미지와 웹 캡처(`.html`)로 둔다. 폴더 안의 경로가 Capturebound 의 화면 키다(docs/guides/captures.md).
 *
 * 코드가 같으면 그림도 같아야 한다. 조금이라도 다르면 고치지 않은 화면이 새 버전으로 올라간다. 그래서 시계를 세운다.
 * 자료는 모두 지어낸 것이다. 올린 캡처는 지울 수 없다.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { saveWebCapture } from 'capturebound/web'
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright'
import { expect, onTestFinished, test, vi } from 'vitest'
import { grantAppLogin, migrate } from '../../server/src/db/migrate.js'
import { buildServer } from '../../server/src/server.js'
import { createScratchDb } from '../../server/src/testing/db.js'
import {
  SESSION_COOKIE,
  cookieHeader,
  createAccount,
  loginAs,
  postAuth,
  testConfig,
  totp,
} from '../../server/src/testing/helpers.js'

const OUT = path.join(import.meta.dirname, '../../../temp/captures')
const NOW = Date.parse('2026-01-06T03:00:00Z')
const PASSWORD = 'example-pass-1'
const PEOPLE = [
  ['minseo@example.com', '한민서', 'admin'],
  ['jiho@example.com', '오지호', 'user'],
  ['yuna@example.com', '서유나', 'user'],
] as const
const PROFILES: Record<string, BrowserContextOptions> = {
  'desktop-1440': { viewport: { width: 1440, height: 900 } },
  'mobile-390': {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
  },
}

type App = Awaited<ReturnType<typeof buildServer>>
type Seeded = Awaited<ReturnType<typeof seed>> & {
  /** 첫 설정을 마치지 않은 다른 서버의 링크. */
  setup: string
  /** 비밀번호 재설정 링크의 키. */
  recoveryKey: string
}
type Shot = {
  /** 화면 키. 한 번 올리면 바꾸지 않는다. 보이는 이름은 `capturebound.yaml` 에 적는다. */
  key: string
  url: (ids: Seeded) => string
  /** 다 그려졌다는 표시. 없으면 화면의 제목. */
  ready?: (page: Page, ids: Seeded) => Promise<unknown>
  /**
   * 목록마다 하나씩, 다 읽은 뒤에만 있는 글. 제목은 목록보다 먼저 나오고 `networkidle` 은 요청 사이가 0.5초 넘게
   * 벌어지면 끝난 것으로 봐서, 이것이 없으면 「불러오는 중…」 이 찍히고도 성공한다.
   */
  reads?: string[]
  /** 기본은 서비스 관리자(한민서). `secondFactor` 는 2단계 인증을 켠 사람(서유나). */
  as?: 'signedOut' | 'secondFactor'
  /** 적으면 그 프로필만 찍는다. */
  only?: string
}

const canvas = (page: Page) => page.locator('.react-flow__node').first().waitFor()
const field = (label: string) => (page: Page) => page.getByLabel(label, { exact: true }).waitFor()

const SHOTS: Shot[] = [
  { key: 'setup', url: ({ setup }) => setup, as: 'signedOut', ready: field('조직 이름') },
  { key: 'login', url: () => '/login', as: 'signedOut', ready: field('비밀번호') },
  {
    key: 'login@second-factor',
    url: () => '/login',
    as: 'signedOut',
    ready: async (page) => {
      await page.getByLabel('이메일 또는 사용자 이름').fill('yuna@example.com')
      await page.getByLabel('비밀번호', { exact: true }).fill(PASSWORD)
      await page.getByRole('button', { name: '로그인', exact: true }).click()
      await page.getByText('인증 앱의 코드').waitFor()
    },
  },
  {
    key: 'invite',
    url: ({ invite }) => `/invite/${invite}`,
    as: 'signedOut',
    ready: field('이름'),
  },
  {
    key: 'reset',
    url: ({ recoveryKey }) => `/recover#${recoveryKey}`,
    as: 'signedOut',
    ready: field('새 비밀번호'),
  },
  {
    key: 'reset@expired',
    url: () => '/reset/not-a-real-link',
    as: 'signedOut',
    ready: (page) => page.getByRole('alert').first().waitFor(),
  },
  { key: 'home', url: () => '/', reads: ['골목 책방'] },
  {
    key: 'org',
    url: ({ org }) => `/org/${org}`,
    reads: [
      '온라인 주문',
      'yuna@example.com',
      'sora@example.com',
      '대기 중인 요청이 없습니다',
      '라이브러리가 없습니다',
    ],
  },
  { key: 'settings', url: () => '/settings', reads: ['책방 노트북', '인증 앱'] },
  {
    key: 'settings@second-factor',
    url: () => '/settings',
    as: 'secondFactor',
    reads: ['10개 남음', '토큰이 없습니다'],
  },
  {
    key: 'admin',
    url: () => '/admin',
    reads: ['yuna@example.com', '보낸 초대가 없습니다', '라이브러리가 없습니다'],
  },
  {
    key: 'project/settings',
    url: ({ project }) => `/p/${project}/settings`,
    reads: ['yuna@example.com'],
  },
  // 좁은 화면의 에디터는 넓은 화면에서 열라는 안내라 찍지 않는다.
  {
    key: 'project/editor',
    url: ({ project }) => `/p/${project}`,
    only: 'desktop-1440',
    ready: canvas,
  },
  {
    key: 'project/editor@table',
    url: ({ project }) => `/p/${project}`,
    only: 'desktop-1440',
    ready: async (page, { table }) => {
      await canvas(page)
      await page
        .locator(`.react-flow__node[data-id="${table}"]`)
        .click({ position: { x: 60, y: 12 } })
      await page.getByTestId('tbl-logical').waitFor()
      await page.mouse.move(0, 0)
    },
  },
]

/** 골목 책방의 주문 DB. */
const TABLES: {
  name: [string, string]
  group: string | null
  at: [number, number]
  columns: [string, string, string, { pk?: true; ref?: string; nullable?: true }?][]
}[] = [
  {
    name: ['회원', 'MEMBER'],
    group: '회원',
    at: [0, 0],
    columns: [
      ['회원 번호', 'MEMBER_ID', 'BIGINT', { pk: true }],
      ['이메일', 'EMAIL', 'VARCHAR(200)'],
      ['이름', 'NAME', 'VARCHAR(50)'],
      ['가입 일시', 'JOINED_AT', 'TIMESTAMP'],
    ],
  },
  {
    name: ['배송지', 'ADDRESS'],
    group: '회원',
    at: [0, 260],
    columns: [
      ['배송지 번호', 'ADDRESS_ID', 'BIGINT', { pk: true }],
      ['회원 번호', 'MEMBER_ID', 'BIGINT', { ref: 'MEMBER' }],
      ['주소', 'LINE', 'VARCHAR(300)'],
    ],
  },
  {
    name: ['주문', 'ORDERS'],
    group: '주문',
    at: [420, 0],
    columns: [
      ['주문 번호', 'ORDER_ID', 'BIGINT', { pk: true }],
      ['회원 번호', 'MEMBER_ID', 'BIGINT', { ref: 'MEMBER' }],
      ['주문 상태', 'STATUS', 'VARCHAR(20)'],
      ['주문 일시', 'ORDERED_AT', 'TIMESTAMP'],
    ],
  },
  {
    name: ['주문 상품', 'ORDER_ITEM'],
    group: '주문',
    at: [420, 260],
    columns: [
      ['주문 상품 번호', 'ORDER_ITEM_ID', 'BIGINT', { pk: true }],
      ['주문 번호', 'ORDER_ID', 'BIGINT', { ref: 'ORDERS' }],
      ['도서 번호', 'BOOK_ID', 'BIGINT', { ref: 'BOOK' }],
      ['수량', 'QUANTITY', 'INT'],
    ],
  },
  {
    name: ['도서', 'BOOK'],
    group: '도서',
    at: [840, 260],
    columns: [
      ['도서 번호', 'BOOK_ID', 'BIGINT', { pk: true }],
      ['제목', 'TITLE', 'VARCHAR(200)'],
      ['가격', 'PRICE', 'INT'],
      ['출간일', 'PUBLISHED_ON', 'DATE', { nullable: true }],
    ],
  },
  {
    name: ['서평', 'REVIEW'],
    group: null,
    at: [840, 0],
    columns: [
      ['서평 번호', 'REVIEW_ID', 'BIGINT', { pk: true }],
      ['도서 번호', 'BOOK_ID', 'BIGINT', { ref: 'BOOK' }],
      ['별점', 'RATING', 'INT'],
      ['본문', 'BODY', 'TEXT', { nullable: true }],
    ],
  },
]

function modelOps(): { ops: object[]; table: string } {
  const ops: object[] = []
  const add = (entity: string, data: Record<string, unknown>) => {
    const id = randomUUID()
    ops.push({ action: 'create', entity, entityId: id, data: { id, ...data } })
    return id
  }
  const palette: Record<string, string> = { 회원: '#94a3b8', 주문: '#7dd3fc', 도서: '#86efac' }
  const groups = Object.fromEntries(
    Object.entries(palette).map(([name, color]) => [
      name,
      add('tableGroup', { name, color, comment: null, alias: '' }),
    ]),
  )
  const tables: Record<string, string> = {}
  const keys: Record<string, string> = {}
  const refs: { child: string; column: string; parent: string }[] = []
  for (const { name, group, at, columns } of TABLES) {
    const [logicalName, physicalName] = name
    const tableId = (tables[physicalName] = add('table', {
      logicalName,
      physicalName,
      comment: null,
      groupId: group && groups[group],
      position: { x: at[0], y: at[1] },
      groupPosition: null,
      custom: {},
    }))
    columns.forEach(([logical, physical, type, opts = {}], order) => {
      const column = add('column', {
        tableId,
        logicalName: logical,
        physicalName: physical,
        type,
        isPk: opts.pk ?? false,
        autoIncrement: opts.pk ?? false,
        nullable: opts.nullable ?? false,
        defaultValue: null,
        order,
        comment: null,
        domainId: null,
        custom: {},
      })
      if (opts.pk) keys[physicalName] = column
      if (opts.ref) refs.push({ child: tableId, column, parent: opts.ref })
    })
  }
  for (const { child, column, parent } of refs) {
    add('relationship', {
      parentTableId: tables[parent],
      childTableId: child,
      columnMappings: [{ childColumnId: column, parentColumnId: keys[parent] }],
      cardinality: '1:N',
      identifying: false,
      name: null,
    })
  }
  return { ops, table: tables['ORDERS']! }
}

/** 로그인한 쿠키로 프로시저를 부른다. */
async function call<T>(app: App, cookie: string, procedure: string, input: object): Promise<T> {
  const res = await app.inject({
    method: 'POST',
    url: `/trpc/${procedure}`,
    headers: { 'content-type': 'application/json', cookie },
    payload: JSON.stringify(input),
  })
  if (res.statusCode !== 200) throw new Error(`준비하지 못했다: ${procedure} ${res.body}`)
  return res.json().result.data as T
}

/** 2단계 인증을 켜고, 그 로그인의 쿠키를 준다. */
async function withSecondFactor(app: App, email: string): Promise<string> {
  const session = await loginAs(app, email, PASSWORD)
  const { secret, state } = (await postAuth(app, 'totp/setup', {}, session)).json()
  const added = await postAuth(app, 'totp', { state, code: totp(secret) }, session)
  if (added.statusCode !== 200) throw new Error(`2단계 인증을 켜지 못했다: ${added.body}`)
  return cookieHeader(added.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? session)
}

/** 사람이 없으면 첫 설정을 기다리는 서버다. */
async function startApp(people: readonly (readonly [string, string, 'admin' | 'user'])[]) {
  const scratch = await createScratchDb()
  onTestFinished(() => scratch.drop())
  await migrate(scratch.pool)
  const url = new URL(scratch.url)
  // `drop` 이 지우는 앱 로그인의 이름이다(testing/db.ts).
  const user = `app_${url.pathname.slice(1)}`
  await grantAppLogin(scratch.pool, user, 'captures')
  for (const [email, name, role] of people)
    await createAccount({ pgPool: scratch.pool }, { email, name, role, password: PASSWORD })
  url.username = user
  url.password = 'captures'
  const app = await buildServer(testConfig({ database: { url: url.href, poolMax: 10 } }))
  onTestFinished(() => app.close())
  await app.listen({ port: 0, host: '127.0.0.1' })
  const { port } = app.server.address() as AddressInfo
  return { app, base: `http://127.0.0.1:${port}`, pool: scratch.pool }
}

async function seed(app: App, cookie: string) {
  type Id = { id: string }
  const org = await call<Id>(app, cookie, 'org.create', { name: '골목 책방' })
  const member = (email: string, role: string) =>
    call<Id>(app, cookie, 'org.members.add', { orgId: org.id, email, role })
  const jiho = await member('jiho@example.com', 'admin')
  const yuna = await member('yuna@example.com', 'member')
  const create = (name: string, description: string) =>
    call<Id>(app, cookie, 'project.create', {
      orgId: org.id,
      name,
      description,
      dialects: ['postgresql'],
    })
  const project = await create('온라인 주문', '책방 누리집의 회원, 도서, 주문')
  await create('재고 관리', '입고와 반품')
  for (const [memberId, role] of [
    [jiho.id, 'editor'],
    [yuna.id, 'viewer'],
  ]) {
    await call(app, cookie, 'project.members.add', { projectId: project.id, memberId, role })
  }
  const { ops, table } = modelOps()
  await call(app, cookie, 'model.mutate', { projectId: project.id, ops })
  await call(app, cookie, 'auth.tokens.create', { name: '책방 노트북' })
  const { token: invite } = await call<{ token: string }>(app, cookie, 'invitation.create', {
    orgId: org.id,
    email: 'sora@example.com',
    orgRole: 'member',
  })
  return { org: org.id, project: project.id, table, invite }
}

async function open(
  browser: Browser,
  base: string,
  options: BrowserContextOptions,
  cookie?: string,
) {
  const context = await browser.newContext({
    ...options,
    baseURL: base,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    reducedMotion: 'reduce',
  })
  if (cookie) {
    const at = cookie.indexOf('=')
    await context.addCookies([
      { name: cookie.slice(0, at), value: cookie.slice(at + 1), url: base },
    ])
  }
  // 바깥으로 나가는 요청은 막는다.
  await context.route(
    (url) => url.origin !== base,
    (route) => route.abort(),
  )
  const page = await context.newPage()
  // `Date` 만 세운다. `page.clock` 은 `requestAnimationFrame` 까지 바꾸고, 웹 캡처에서 글꼴이 빠진다.
  await page.addInitScript((now) => {
    const RealDate = Date
    RealDate.now = () => now
    globalThis.Date = new Proxy(RealDate, {
      construct: (target, args, self) =>
        Reflect.construct(target, args.length > 0 ? args : [now], self),
      apply: () => new RealDate(now).toString(),
    })
  }, NOW)
  return page
}

/** 글꼴이 다 오고 움직임이 멎은 뒤에 찍는다. 긴 화면은 창의 높이를 화면의 길이로 늘려 찍는다. */
async function snap(page: Page, file: string): Promise<void> {
  await page.evaluate(async () => {
    // 버전을 올릴 때마다 모든 화면이 바뀐 것으로 나오지 않게 한다.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const texts: Node[] = []
    while (walker.nextNode()) texts.push(walker.currentNode)
    const at = texts.findIndex((node) => node.textContent === 'v')
    if (at >= 0) texts[at + 1]!.textContent = '0.0.0'
    await document.fonts.ready
  })
  const { width, height } = page.viewportSize()!
  const full = await page.evaluate(() => document.documentElement.scrollHeight)
  if (full > height) await page.setViewportSize({ width, height: full })
  // 화면이 멎을 때까지 — 같은 그림이 두 번 나오면 멎은 것이다.
  const shoot = () => page.screenshot({ animations: 'disabled', caret: 'hide' })
  let last = await shoot()
  await expect
    .poll(
      async () => {
        const next = await shoot()
        const same = next.equals(last)
        last = next
        return same
      },
      { interval: 200, timeout: 10_000 },
    )
    .toBe(true)
  await mkdir(path.dirname(file), { recursive: true })
  await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' })
  await saveWebCapture(page, file)
}

test('captures', async () => {
  await rm(OUT, { recursive: true, force: true })
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  onTestFinished(() => void vi.useRealTimers())
  const [{ app, base, pool }, fresh] = await Promise.all([startApp(PEOPLE), startApp([])])
  const cookie = cookieHeader(await loginAs(app, 'minseo@example.com', PASSWORD))
  const seeded = await seed(app, cookie)
  const cookies = {
    signedOut: undefined,
    secondFactor: await withSecondFactor(app, 'yuna@example.com'),
  }
  // 등록일이 화면에 나온다. DB 의 시계는 세우지 못한다.
  await pool.query('UPDATE core.totp SET created_at = $1', [new Date(NOW)])
  const printed: string[] = []
  await fresh.app.logins.createSetupKey((line) => printed.push(line))
  const { url: recovery } = await app.logins.createRecoveryLink('jiho')
  const ids: Seeded = {
    ...seeded,
    setup: `${fresh.base}/setup${/#\S+/.exec(printed.join('\n'))![0]}`,
    recoveryKey: new URL(recovery).hash.slice(1),
  }

  const browser = await chromium.launch({
    args: ['--disable-partial-raster', '--num-raster-threads=1', '--disable-gpu'],
  })
  onTestFinished(() => browser.close())
  await Promise.all(
    Object.entries(PROFILES).map(async ([profile, options]) => {
      for (const { key, url, ready, reads = [], as, only } of SHOTS) {
        if (only && only !== profile) continue
        const target = new URL(url(ids), base)
        const page = await open(browser, target.origin, options, as ? cookies[as] : cookie)
        await page.goto(target.href)
        await (ready ? ready(page, ids) : page.getByRole('heading', { level: 1 }).first().waitFor())
        for (const text of reads) await page.getByText(text, { exact: true }).first().waitFor()
        await page.waitForLoadState('networkidle')
        await snap(page, path.join(OUT, `${key}~${profile}.png`))
        await page.context().close()
      }
    }),
  )
})
