import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { createEmptyModel } from '@erdd/core'
import { UIProvider } from '@develma/ui'
import { TRPCProvider } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { mockTrpcFetch } from '@/testing/trpc-mock'
import { grantEditPermission } from '@/testing/editor-store'
import { useEditorStore } from './store.js'
import { DdlImportDialog } from './ddl-import-dialog.js'

const PROJECT_ID = '018f6b0e-0000-7000-8000-0000000000dd'

const DDL = `
CREATE TABLE MBR (MBR_NO bigint NOT NULL, MBR_NM varchar(100), PRIMARY KEY (MBR_NO));
COMMENT ON TABLE MBR IS '회원';`

function renderDialog(onOpenChange: (open: boolean) => void = () => {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trpcClient = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] })
  const w = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <UIProvider>{children}</UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
  render(<DdlImportDialog projectId={PROJECT_ID} open onOpenChange={onOpenChange} />, {
    wrapper: w,
  })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useEditorStore.getState().reset()
})

describe('DdlImportDialog', () => {
  it('DDL을 붙여넣으면 미리보기에 개수가 뜬다', async () => {
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste(DDL)
    expect(await screen.findByText(/테이블 1개/)).toBeInTheDocument()
    expect(screen.getByText(/컬럼 2개/)).toBeInTheDocument()
  })

  it('건너뛴 구문을 경고로 보여준다', async () => {
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste('GRANT SELECT ON A TO B;')
    expect(await screen.findByText(/건너뛰었습니다/)).toBeInTheDocument()
  })

  it('적용하면 단일 mutation이 나간다', async () => {
    const calls: unknown[] = []
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return { data: { seq: 2 } }
      },
    })
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste(DDL)
    await userEvent.click(await screen.findByRole('button', { name: /만들기$/ }))
    await waitFor(() => expect(calls).toHaveLength(1))
  })

  it('방언을 수동으로 바꾸면 파싱 결과가 갱신된다', async () => {
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    // ⚠️ 픽스처는 자동 감지값과 수동 선택값이 **달라야** 한다. 'CREATE TABLE A (C1 CLOB);' 만 쓰면
    // CLOB 하나로 detectDialect가 이미 'oracle'을 감지해(ddl-parse.ts의 SIGNATURES, 경쟁 시그니처
    // 없음), selectOptions로 'oracle'을 골라도 이미 활성인 값을 다시 고르는 것이 된다 — manualDialect
    // 오버라이드 기구를 통째로 지워도(dialect = detected ?? 'postgresql') 통과한다.
    // 그래서 백틱·ENGINE= 으로 mysql로 자동 감지되게(detectDialect로 직접 확인: 'mysql') 둔다.
    // mysql에는 CLOB 규칙이 없어 '알지 못해' 경고가 나고, oracle로 바꿔야 비로소 CLOB → TEXT
    // 모호성 경고로 바뀐다 — 오버라이드가 실제로 동작해야만 통과한다.
    await userEvent.paste('CREATE TABLE `A` (C1 CLOB) ENGINE=InnoDB;')
    expect(await screen.findByText(/알 수 없는 타입/)).toBeInTheDocument()
    expect(screen.queryByText(/TEXT로 읽었습니다/)).toBeNull()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: '방언' }), 'oracle')
    expect(await screen.findByText(/TEXT로 읽었습니다/)).toBeInTheDocument()
    expect(screen.queryByText(/알 수 없는 타입/)).toBeNull()
  })

  // I-1: 경고의 target(어느 테이블·컬럼인지)이 렌더돼야 한다 — 그렇지 않으면 컬럼 여러
  // 개를 가져올 때 같은 문구가 반복되고 어느 컬럼인지 알 수 없다.
  it('경고에 대상 위치를 함께 보여준다', async () => {
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste('CREATE TABLE MBR (MBR_NO bigint);')
    expect(await screen.findByText('MBR.MBR_NO')).toBeInTheDocument()
  })

  it('pg_dump 에서 담지 못한 것을 논리명 경고보다 먼저 보여준다', async () => {
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste(`SELECT pg_catalog.set_config('search_path', '', false);
CREATE TABLE public.loan (id integer NOT NULL, org_id integer NOT NULL, tags text[]);
ALTER TABLE ONLY public.loan ADD CONSTRAINT loan_pkey PRIMARY KEY (org_id, id);
CREATE INDEX loan_org ON public.loan USING btree (org_id) WHERE (id > 0);`)
    const items = within(await screen.findByRole('list', { name: '가져오기 경고' })).getAllByRole(
      'listitem',
    )
    expect(items.map((li) => li.textContent).slice(0, 3)).toEqual([
      'loan.tags 알 수 없는 타입이라 그대로 두었습니다: text[]',
      'loan 기본 키의 컬럼 순서를 저장할 수 없어 테이블의 컬럼 순서로 바꿨습니다: (org_id, id) → (id, org_id)',
      'loan.loan_org 인덱스의 옵션을 저장할 수 없어 제외했습니다: loan_org WHERE (id > 0)',
    ])
    expect(screen.getByText(/인덱스 1개/)).toBeInTheDocument()
  })

  // I-1: 미리보기의 "건너뜀 N개"에 건너뛴 테이블 이름도 함께 보여야 어느 테이블이 겹쳤는지
  // 알 수 있다.
  //
  // ⚠️ `screen.findByText(/MBR/)` 로 찾지 마라 — 붙여넣은 DDL 텍스트가 <textarea>에 그대로
  // echo되어 그 안에 이미 'MBR'이 들어 있으므로, 이 배너를 구현하지 않아도 통과한다.
  // "건너뜀 N개"는 요약 문단에서만 나오는 문구이므로 그 문단 텍스트 안에 테이블 이름이 함께
  // 있는지로 범위를 좁힌다.
  it('건너뛴 테이블 이름을 미리보기에 보여준다', async () => {
    const model = createEmptyModel()
    model.tables['t1'] = {
      id: 't1',
      logicalName: '회원',
      physicalName: 'MBR',
      comment: null,
      groupId: null,
      position: { x: 0, y: 0 },
      groupPosition: null,
      custom: {},
    }
    useEditorStore.getState().setLoaded(model, 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste('CREATE TABLE MBR (MBR_NO bigint);')
    // ⚠️ 문구까지 못 박는다 — 「이미 있는 이름」은 머릿말이 이름을 되돌리면 거짓이 된다
    // (나열되는 것은 DDL 원문 이름이고 부딪힌 것은 되돌린 이름이다).
    expect(await screen.findByText(/건너뜀 1개 \(이름 중복: MBR\)/)).toBeInTheDocument()
  })

  // A-3: 요약 줄의 「건너뜀 N개」는 **사유를 가리지 않고** 건너뛴 테이블을 다 센다.
  // 픽스처가 두 사유를 한 입력에 담는다 — MBR 은 모델의 기존 테이블과 겹치고(옛날부터 세던
  // 갈래), ORD 는 DDL 안에서 두 번 나온다(새로 세는 갈래). 2개라야 뒤엣것이 포함된 것이고,
  // 1개면 같은 자리에서 어떤 건너뜀은 세고 어떤 건너뜀은 안 센다는 뜻이다.
  it('DDL 안에서 겹쳐 건너뛴 테이블도 「건너뜀 N개」에 포함해 센다', async () => {
    const model = createEmptyModel()
    model.tables['t1'] = {
      id: 't1',
      logicalName: '회원',
      physicalName: 'MBR',
      comment: null,
      groupId: null,
      position: { x: 0, y: 0 },
      groupPosition: null,
      custom: {},
    }
    useEditorStore.getState().setLoaded(model, 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste(
      [
        'CREATE TABLE MBR (A bigint);',
        'CREATE TABLE ORD (B bigint);',
        'CREATE TABLE ORD (C bigint);',
      ].join('\n'),
    )
    expect(await screen.findByText(/건너뜀 2개 \(이름 중복: MBR, ORD\)/)).toBeInTheDocument()
  })

  // 「편집 권한이 없으면 진입점이 없다」는 header-tools.test.tsx 가 본다 — canEdit 가드가
  // 이 컴포넌트가 아니라 「파일 ▾」 메뉴 항목에 있기 때문이다.

  it('5,000건을 넘는 가져오기는 막지 않고 나눠 보내며 버튼에 진행을 보인다', async () => {
    const calls: { ops: unknown[]; summary?: string }[] = []
    let release!: () => void
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input as { ops: unknown[]; summary?: string })
        if (calls.length === 1) return { data: { seq: 2 } }
        return new Promise((resolve) => {
          release = () => resolve({ data: { seq: 3 } })
        })
      },
    })
    const onOpenChange = vi.fn()
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog(onOpenChange)
    // 테이블 1 + 컬럼 5,001 = op 5,002 → 조각 5,000 + 2. 테이블을 하나로 두어 자동 배치 비용을 피한다.
    const columns = Array.from({ length: 5001 }, (_, i) => `C${i} int`).join(', ')
    fireEvent.change(screen.getByRole('textbox', { name: 'DDL' }), {
      target: { value: `CREATE TABLE T (${columns});` },
    })
    const apply = await screen.findByRole(
      'button',
      { name: '1개 테이블 만들기' },
      { timeout: 30000 },
    )
    expect(screen.queryByText(/한 번에 가져올 수 있는 양을 넘었습니다/)).toBeNull()
    await userEvent.click(apply)
    expect(
      await screen.findByRole('button', { name: '적용 중… 1 / 2' }, { timeout: 30000 }),
    ).toBeDisabled()
    release()
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false), { timeout: 30000 })
    expect(calls.map((c) => c.ops.length)).toEqual([5000, 2])
    expect(calls.map((c) => c.summary)).toEqual(['DDL 가져오기 (1/2)', 'DDL 가져오기 (2/2)'])
  }, 60000)

  it('조각 적용이 실패로 끝나면 진행 표시가 걷히고 적용 버튼이 다시 열린다', async () => {
    // 첫 조각이 거절된다 — 서버에 바뀐 것이 없어 되맞춘 모델도 비어 있고 미리보기가 그대로 남는다.
    const calls: unknown[] = []
    let fail!: () => void
    mockTrpcFetch({
      'model.mutate': (input) => {
        calls.push(input)
        return new Promise((resolve) => {
          fail = () => resolve({ error: { code: -32009, message: '다른 편집과 겹쳤습니다' } })
        })
      },
      'model.get': () => ({ data: { model: createEmptyModel(), seq: 1 } }),
    })
    const onOpenChange = vi.fn()
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog(onOpenChange)
    const columns = Array.from({ length: 5001 }, (_, i) => `C${i} int`).join(', ')
    fireEvent.change(screen.getByRole('textbox', { name: 'DDL' }), {
      target: { value: `CREATE TABLE T (${columns});` },
    })
    await userEvent.click(
      await screen.findByRole('button', { name: '1개 테이블 만들기' }, { timeout: 30000 }),
    )
    expect(
      await screen.findByRole('button', { name: '적용 중… 0 / 2' }, { timeout: 30000 }),
    ).toBeDisabled()
    fail()
    await waitFor(
      () => expect(screen.getByRole('button', { name: '1개 테이블 만들기' })).toBeEnabled(),
      { timeout: 30000 },
    )
    expect(screen.queryByText(/적용 중…/)).toBeNull()
    expect(calls).toHaveLength(1)
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  }, 60000)
})

describe('DdlImportDialog — DBML 형식', () => {
  /** DBML 본문을 textarea에 넣는다. userEvent.type은 `{`·`[`를 특수 키로 해석하므로 쓰지 않는다. */
  const typeSchema = (el: HTMLElement, value: string): void => {
    fireEvent.change(el, { target: { value } })
  }

  const openDbml = async () => {
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('radio', { name: 'DBML' }))
  }

  it('DBML 을 고르면 DBML 파서로 미리보기를 만든다', async () => {
    await openDbml()
    typeSchema(
      screen.getByRole('textbox', { name: 'DBML' }),
      'Table "MBR" {\n  "MBR_NO" bigint [pk]\n}',
    )
    expect(await screen.findByText(/테이블 1개/)).toBeInTheDocument()
  })

  it('DBML 의 database_type 으로 방언을 자동 감지한다', async () => {
    await openDbml()
    typeSchema(
      screen.getByRole('textbox', { name: 'DBML' }),
      'Project "P" {\n  database_type: \'Oracle\'\n}',
    )
    await waitFor(() => {
      expect((screen.getByLabelText('방언') as HTMLSelectElement).value).toBe('oracle')
    })
  })

  it('DBML 은 그룹 수를 미리보기에 보인다', async () => {
    await openDbml()
    typeSchema(
      screen.getByRole('textbox', { name: 'DBML' }),
      'Table "MBR" {\n  "A" int\n}\nTableGroup "회원" {\n  "MBR"\n}',
    )
    expect(await screen.findByText(/그룹 1개/)).toBeInTheDocument()
  })
})

/**
 * 가져오기가 프로젝트의 테이블 옵션도 갱신할지.
 *
 * ⚠️ **모델 변경과 갈린다** — 모델은 undo 되지만 프로젝트 설정은 op 로그 밖이라 되돌아가지
 * 않는다. 그래서 `model.mutate` **뒤에** `project.update` 를 따로 부르고, 그 사실을 문구로 알린다.
 */
describe('DdlImportDialog — 테이블 옵션', () => {
  const OPT_DDL =
    'CREATE TABLE ORD (ORD_NO bigint NOT NULL, PRIMARY KEY (ORD_NO))' +
    ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;'
  const box = () => screen.getByRole('checkbox', { name: /프로젝트의 테이블 옵션/ })

  const setup = async (
    over: {
      mysql?: string
      canManage?: boolean
    } = {},
  ) => {
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission({ canEdit: true, canManage: over.canManage ?? true })
    useEditorStore.setState({
      tableOptions: { postgresql: '', mysql: over.mysql ?? '', oracle: '', mssql: '' },
    })
    renderDialog()
    await userEvent.selectOptions(screen.getByLabelText('방언'), 'mysql')
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste(OPT_DDL)
    await screen.findByText(/테이블 1개/)
  }

  it('채택값이 있으면 체크박스와 채택값을 보여 준다', async () => {
    await setup()
    expect(box()).toBeInTheDocument()
    // 체크박스 옆 설명이 채택값을 그대로 보여 준다(원문 textarea 와 구분해 라벨 안에서 찾는다).
    expect(box().closest('div')!.textContent).toContain('ENGINE=InnoDB DEFAULT CHARSET=utf8mb4')
  })

  it('현재 값이 비었으면 기본 켬', async () => {
    await setup({ mysql: '' })
    expect(box()).toBeChecked()
  })

  it('⚠️ 값이 있고 다르면 기본 끔 — 조용한 덮어쓰기가 이 저장소에서 가장 비싼 사고다', async () => {
    await setup({ mysql: 'ENGINE=MyISAM' })
    expect(box()).not.toBeChecked()
  })

  it('canManage 가 아니면 체크박스를 렌더하지 않는다 — 설정 변경은 manage 다', async () => {
    await setup({ canManage: false })
    expect(screen.queryByRole('checkbox', { name: /프로젝트의 테이블 옵션/ })).toBeNull()
  })

  it('채택할 옵션이 없으면 체크박스가 없다', async () => {
    useEditorStore.getState().setLoaded(createEmptyModel(), 1, PROJECT_ID)
    grantEditPermission()
    renderDialog()
    await userEvent.click(screen.getByRole('textbox', { name: 'DDL' }))
    await userEvent.paste(DDL)
    await screen.findByText(/테이블 1개/)
    expect(screen.queryByRole('checkbox', { name: /프로젝트의 테이블 옵션/ })).toBeNull()
  })

  it('켠 채로 적용하면 model.mutate 뒤에 project.update 를 부른다', async () => {
    const calls: string[] = []
    mockTrpcFetch({
      'model.mutate': () => {
        calls.push('model.mutate')
        return { data: { seq: 2, ops: [] } }
      },
      'project.update': (input) => {
        calls.push('project.update')
        expect(input).toMatchObject({
          tableOptions: {
            postgresql: '',
            mysql: 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
            oracle: '',
            mssql: '',
          },
        })
        return { data: { ok: true } }
      },
    })
    await setup({ mysql: '' })
    await userEvent.click(screen.getByRole('button', { name: /테이블 만들기/ }))
    await waitFor(() => expect(calls).toEqual(['model.mutate', 'project.update']))
  })

  it('끈 채로 적용하면 project.update 를 부르지 않는다', async () => {
    const calls: string[] = []
    mockTrpcFetch({
      'model.mutate': () => {
        calls.push('model.mutate')
        return { data: { seq: 2, ops: [] } }
      },
      'project.update': () => {
        calls.push('project.update')
        return { data: { ok: true } }
      },
    })
    await setup({ mysql: '' })
    await userEvent.click(box())
    await userEvent.click(screen.getByRole('button', { name: /테이블 만들기/ }))
    await waitFor(() => expect(calls).toEqual(['model.mutate']))
  })
})
