import { useRef, useState } from 'react'
import { useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Cell,
  Checkbox,
  Code,
  Column,
  EmptyState,
  Field,
  Link,
  NativeSelect,
  Row,
  Table,
  TableBody,
  TableHeader,
  Text,
  TextInput,
  useConfirm,
  PageHeader,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import {
  DEFAULT_NAMING_RULES,
  DIALECTS,
  composeTableLogicalName,
  composeTablePhysicalName,
  createEmptyModel,
  type NamingRules,
  type ProjectModel,
  type TableOptions,
} from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { useDraftInput } from '@/lib/use-draft'
import { icon } from '@/components/icon'
import { Loading, LoadError } from '@/components/load-state'
import { useIsLocal } from '@/components/require-auth'
import { Section } from '@/components/section'

function ProjectMembers({ projectId, orgId }: { projectId: string; orgId: string }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const heading = useRef<HTMLHeadingElement>(null)
  const projectMembers = useQuery(trpc.project.members.list.queryOptions({ projectId }))
  const orgMembers = useQuery(trpc.org.members.list.queryOptions({ orgId }))
  const [memberId, setMemberId] = useState('')
  const [role, setRole] = useState<'admin' | 'editor' | 'viewer'>('editor')
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: trpc.project.members.list.queryKey({ projectId }) })
  const add = useMutation(
    trpc.project.members.add.mutationOptions({
      onSuccess: async () => {
        toast.success('멤버를 추가했습니다')
        setMemberId('')
        await invalidate()
      },
      onError: (err) => toast.error(err.message),
    }),
  )
  const remove = useMutation(trpc.project.members.remove.mutationOptions({ onSuccess: invalidate }))
  const candidates = orgMembers.data?.filter(
    (om) => !projectMembers.data?.some((pm) => pm.memberId === om.id),
  )

  return (
    <Section title="프로젝트 멤버" headingRef={heading}>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (memberId) add.mutate({ projectId, memberId, role })
        }}
      >
        <Field label="조직 멤버 추가" className="w-64 max-w-full">
          <NativeSelect value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">멤버 선택</option>
            {candidates?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.email})
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="역할" className="w-28">
          <NativeSelect value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
            <option value="admin">Admin</option>
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </NativeSelect>
        </Field>
        <Button type="submit" label="추가" loading={add.isPending} disabled={!memberId} />
      </form>
      {projectMembers.isError && (
        <LoadError
          message={projectMembers.error.message}
          onRetry={() => void projectMembers.refetch()}
        />
      )}
      <Table aria-label="프로젝트 멤버" narrow="stack">
        <TableHeader>
          <Column isRowHeader>이름</Column>
          <Column>이메일</Column>
          <Column>역할</Column>
          <Column align="end">동작</Column>
        </TableHeader>
        <TableBody
          renderEmptyState={() =>
            projectMembers.isPending ? (
              <Loading className="py-8 text-center" />
            ) : projectMembers.isError ? null : (
              <EmptyState size="sm" title="프로젝트 멤버가 없습니다." />
            )
          }
        >
          {(projectMembers.data ?? []).map((pm) => (
            <Row key={pm.id} id={pm.id}>
              <Cell nowrap>{pm.name}</Cell>
              <Cell className="font-mono">{pm.email}</Cell>
              <Cell>
                <Badge>{pm.role}</Badge>
              </Cell>
              <Cell align="end" label="">
                <Button
                  color="danger"
                  size="sm"
                  label="제거"
                  onClick={() =>
                    void confirm({
                      tone: 'danger',
                      title: `${pm.name}님을 프로젝트에서 제거할까요?`,
                      description: '프로젝트에서 받은 역할이 사라집니다. 조직에는 그대로 남습니다.',
                      confirmLabel: '제거',
                      fallbackFocusRef: heading,
                      onConfirm: () => remove.mutateAsync({ projectId, projectMemberId: pm.id }),
                    })
                  }
                />
              </Cell>
            </Row>
          ))}
        </TableBody>
      </Table>
    </Section>
  )
}

/**
 * 템플릿을 현재 모델의 테이블 하나에 적용해 보여 준다. 모델에 테이블이 없으면
 * 가상 예시로 떨어진다 — 새 프로젝트에서도 형식을 확인할 수 있어야 한다.
 *
 * ⚠️ 여기의 `DEFAULT_NAMING_RULES` 는 **폴백이 아니라 「미리보기는 템플릿만 본다」**는 뜻이다 —
 * 조합은 case·separator·maxLengthBytes 를 쓰지 않는다. 다른 규칙을 섞으면 오해를 만든다.
 */
function TemplatePreview({
  kind,
  template,
  model,
}: {
  kind: 'physical' | 'logical'
  template: string
  model: ProjectModel | undefined
}) {
  if (template === '') return null
  const table = model === undefined ? undefined : Object.values(model.tables)[0]
  const sample: ProjectModel =
    table !== undefined && model !== undefined
      ? model
      : {
          ...createEmptyModel(),
          tableGroups: {
            g: { id: 'g', name: '회원관리', color: '#eeeeee', comment: null, alias: 'MBR' },
          },
          tables: {
            t: {
              id: 't',
              logicalName: '주문',
              physicalName: 'ORD',
              comment: null,
              groupId: 'g',
              position: { x: 0, y: 0 },
              groupPosition: null,
              custom: {},
            },
          },
        }
  const target = table ?? sample.tables['t']!
  const composed =
    kind === 'physical'
      ? composeTablePhysicalName(target, sample, {
          ...DEFAULT_NAMING_RULES,
          tablePhysicalTemplate: template,
        })
      : composeTableLogicalName(target, sample, {
          ...DEFAULT_NAMING_RULES,
          tableLogicalTemplate: template,
        })
  return (
    <span className="block">
      미리보기: <span className="font-mono text-ui-fg">{composed}</span>
    </span>
  )
}

/**
 * 명명 규칙 중 **논리명 구분자와 테이블 물리명 형식**을 연다.
 * case·separator·maxLengthBytes 는 각자 기존 모델에 미치는 영향이 달라 함께 열지 않는다 —
 * 특히 separator 를 바꾸면 물리명 전체가 재생성 대상이 된다.
 */
function NamingRulesSection({
  projectId,
  namingRules,
}: {
  projectId: string
  namingRules: NamingRules
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const update = useMutation(
    trpc.project.update.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: trpc.project.get.queryKey({ projectId }) })
      },
      onError: (err) => toast.error(err.message),
    }),
  )
  // 미리보기는 현재 모델의 테이블 하나로 만든다 — 에디터가 이미 쓰는 쿼리라 캐시를 탄다.
  const model = useQuery(trpc.model.get.queryOptions({ projectId }))
  // 매 글자마다 mutate 하지 않는다 — 초안으로 받고 blur 에 커밋한다.
  const patchRules = (patch: Partial<NamingRules>) =>
    update.mutate({ projectId, namingRules: { ...namingRules, ...patch } })
  const physicalInput = useDraftInput(
    namingRules.tablePhysicalTemplate,
    projectId,
    (tablePhysicalTemplate) => patchRules({ tablePhysicalTemplate }),
  )
  const logicalInput = useDraftInput(
    namingRules.tableLogicalTemplate,
    projectId,
    (tableLogicalTemplate) => patchRules({ tableLogicalTemplate }),
  )

  return (
    <Section title="명명 규칙">
      <div className="grid gap-1">
        <Checkbox
          isSelected={namingRules.logicalSeparator === '_'}
          isDisabled={update.isPending}
          onChange={(isSelected) =>
            update.mutate({
              projectId,
              namingRules: { ...namingRules, logicalSeparator: isSelected ? '_' : '' },
            })
          }
        >
          논리명을 밑줄로 구분
        </Checkbox>
        <Text as="p" size="xs" color="muted">
          켜면 논리명을 「회원_주문_번호」처럼 단어마다 밑줄로 나눠 적습니다. 끄더라도 이미 저장된
          논리명의 밑줄은 그대로 남습니다.
        </Text>
      </div>
      <Field
        label="테이블 물리명 형식"
        description={
          <>
            비우면 입력한 물리명을 그대로 씁니다. 쓸 수 있는 변수: <TemplateVariables />
            <TemplatePreview
              kind="physical"
              template={physicalInput.value}
              model={model.data?.model}
            />
          </>
        }
      >
        <TextInput className="font-mono" {...physicalInput} disabled={update.isPending} />
      </Field>
      <Field
        label="테이블 논리명 형식"
        description={
          <>
            비우면 입력한 논리명을 그대로 씁니다. 산출물(DDL 코멘트·DBML·Excel)에만 쓰이고 용어
            사전·단어 검사·물리명 재생성은 입력한 논리명을 그대로 봅니다. 쓸 수 있는 변수:{' '}
            <TemplateVariables />
            <TemplatePreview
              kind="logical"
              template={logicalInput.value}
              model={model.data?.model}
            />
          </>
        }
      >
        <TextInput className="font-mono" {...logicalInput} disabled={update.isPending} />
      </Field>
    </Section>
  )
}

const TEMPLATE_VARIABLES = ['{그룹별칭}', '{그룹명}', '{물리명}', '{논리명}', '{커스텀:항목이름}']

function TemplateVariables() {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {TEMPLATE_VARIABLES.map((v) => (
        <Code key={v} size="sm">
          {v}
        </Code>
      ))}
    </span>
  )
}

/**
 * 프로젝트 수준 테이블 옵션. `CREATE TABLE` 의 닫는 괄호 뒤에 그대로 붙는
 * **방언별 자유 문자열**이다 — 검증하지 않는다(`Domain.dialectTypes` 와 같은 방침).
 *
 * ⚠️ **언제나 네 키를 전부 실어 보낸다.** 쓰기 스키마가 strict 라 부분 페이로드는 400 이고,
 * 그 strict 가 「한 칸만 보낸 화면이 나머지 셋을 지우는」 사고를 막는 장치다(naming.md 「논리명 구분자」 의 「읽기 스키마와 쓰기 스키마를 같은 것으로 쓰지 마라」).
 *
 * **네 칸을 다 보인다** — 도메인 편집의 「방언별 물리 타입 (선택)」과 같은 모양이어야
 * 사용자가 배운 것을 다시 쓴다. 방언은 나중에 추가되는데 숨겨 두면 추가한 순간 「전에 적어 둔
 * 값이 있었나」를 알 수 없다.
 */
function TableOptionsSection({
  projectId,
  tableOptions,
}: {
  projectId: string
  tableOptions: TableOptions
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const update = useMutation(
    trpc.project.update.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: trpc.project.get.queryKey({ projectId }) })
      },
      onError: (err) => toast.error(err.message),
    }),
  )

  return (
    <Section
      title="테이블 옵션"
      description={
        <>
          DDL 로 내보낼 때 <Code size="sm">CREATE TABLE</Code> 의 닫는 괄호 뒤에 그대로 붙습니다.
          모든 테이블에 같은 값이 붙습니다. 예:{' '}
          <Code size="sm">ENGINE=InnoDB DEFAULT CHARSET=utf8mb4</Code>
        </>
      }
    >
      <Alert color="warn">
        여기에 <Code size="sm">COMMENT=</Code> 를 적지 마세요 — 되읽을 때 테이블 코멘트로 잘못
        읽힙니다.
      </Alert>
      {DIALECTS.map((d) => (
        <Field key={d} label={d}>
          <TableOptionInput
            projectId={projectId}
            value={tableOptions[d]}
            isDisabled={update.isPending}
            // 네 키를 전부 보낸다(위 ⚠️).
            onCommit={(v) =>
              update.mutate({ projectId, tableOptions: { ...tableOptions, [d]: v } })
            }
          />
        </Field>
      ))}
    </Section>
  )
}

/** 매 글자마다 보내지 않는다 — 초안으로 받고 blur 에 커밋한다(템플릿 입력과 같은 관례). */
function TableOptionInput(props: {
  projectId: string
  value: string
  isDisabled: boolean
  onCommit: (value: string) => void
}) {
  const input = useDraftInput(props.value, props.projectId, props.onCommit)
  return <TextInput {...input} className="font-mono" disabled={props.isDisabled} />
}

export function ProjectSettingsPage() {
  const { projectId = '' } = useParams()
  const trpc = useTRPC()
  const project = useQuery(trpc.project.get.queryOptions({ projectId }))
  // 프로젝트 멤버는 org.members.list 를 부른다 — 로컬 서버에는 조직이 없다.
  const isLocal = useIsLocal()

  if (project.isPending) return <Loading />
  if (project.isError)
    return <LoadError message={project.error.message} onRetry={() => void project.refetch()} />

  const p = project.data
  // 판정은 서버가 한다. 역할 조합식을 여기서 재현하면 perm.ts 가 바뀔 때 조용히 어긋난다
  // (같은 응답에 canManage 가 실려 온다).
  const canManage = p.canManage

  return (
    <div className="grid gap-8">
      <div className="grid gap-3">
        <Link
          href={`/p/${projectId}`}
          color="muted"
          underline="hover"
          className="inline-flex items-center gap-1 justify-self-start"
        >
          {icon(ArrowLeft)}
          에디터로
        </Link>
        <PageHeader size="md" title={p.name}>
          <Text as="p" color="muted">
            {p.description || '설명 없음'}
          </Text>
        </PageHeader>
        <div className="flex flex-wrap gap-1">
          {p.dialects.map((d) => (
            <Badge key={d} variant="outline" className="font-mono">
              {d}
            </Badge>
          ))}
          {p.myRole && <Badge>내 역할: {p.myRole}</Badge>}
        </div>
      </div>

      {canManage && <NamingRulesSection projectId={projectId} namingRules={p.namingRules} />}
      {canManage && <TableOptionsSection projectId={projectId} tableOptions={p.tableOptions} />}
      {canManage && !isLocal && <ProjectMembers projectId={projectId} orgId={p.orgId} />}
    </div>
  )
}
