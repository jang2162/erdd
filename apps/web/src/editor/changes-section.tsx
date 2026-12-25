import { useState } from 'react'
import {
  Alert,
  Badge,
  Button,
  CodeBlock,
  Field,
  Heading,
  List,
  ListItem,
  Text,
  TextInput,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import {
  LOCAL_CHANGES_UNSAVED_MESSAGE,
  formatChangeIssue,
  type ChangeRecordSummary,
} from '@erdd/core'
import { formatCount, formatCreatedAt } from '@/lib/format'
import { LoadError } from '@/components/load-state'
import { useCreateLocalChange, useLocalChanges } from './use-local-changes.js'

function RecordRow({ record }: { record: ChangeRecordSummary }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <ListItem
      title={
        <span className="inline-flex items-center gap-2">
          {record.name}
          {record.baseline && <Badge>기준선</Badge>}
        </span>
      }
      aria-expanded={expanded}
      onClick={() => setExpanded((v) => !v)}
      footer={
        expanded && (
          <CodeBlock tabIndex={0} className="max-h-72 overflow-auto">
            {record.text}
          </CodeBlock>
        )
      }
    >
      {formatCreatedAt(record.created)} · 문장 {formatCount(record.statementCount)}개 ·{' '}
      {record.file}
    </ListItem>
  )
}

/**
 * 「버전」 → 「변경 기록」 탭(로컬 모드 전용). 미기록 변경 미리보기는 **화면 모델 기준**이고
 * (미저장 편집 포함), 만들기는 저장된 상태에서만 된다. 규칙은 guide 「변경 기록 — `.erddc` 문법과
 * 재생 규칙」.
 */
export function ChangesSection() {
  const status = useLocalChanges()
  const create = useCreateLocalChange()
  const [name, setName] = useState('')
  const data = status.data
  const pendingCount = data?.pending?.count ?? 0
  const locked = data === undefined || data.error !== null || data.unsaved || pendingCount === 0

  const onCreate = async () => {
    try {
      const r = await create.mutateAsync({ name: name.trim() })
      if (r.ok) {
        toast.success(`변경 기록을 만들었습니다: ${r.file}`)
        setName('')
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('변경 기록을 만들지 못했습니다. 다시 시도하세요.')
    }
  }

  return (
    <div className="grid gap-4">
      {status.isError && (
        <LoadError
          message="변경 기록을 불러오지 못했습니다"
          onRetry={() => void status.refetch()}
        />
      )}
      {data?.error && (
        <Alert color="danger" live="assertive">
          오류: {formatChangeIssue(data.error)}
        </Alert>
      )}
      {data?.warnings.map((w, i) => (
        <Alert key={i} color="warn">
          기록 간 경합: {formatChangeIssue(w)}
        </Alert>
      ))}
      {data?.unsaved && (
        <Text as="p" color="muted">
          {LOCAL_CHANGES_UNSAVED_MESSAGE}
        </Text>
      )}

      <div className="grid gap-2">
        <Heading level={3} size="title">
          미기록 변경
        </Heading>
        {data?.pending && pendingCount === 0 && (
          <Text as="p" color="muted">
            기록할 변경이 없습니다
          </Text>
        )}
        {data?.pending && pendingCount > 0 && (
          <CodeBlock
            role="region"
            tabIndex={0}
            aria-label="미기록 변경 미리보기"
            className="max-h-60 overflow-auto"
          >
            {data.pending.text}
          </CodeBlock>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void onCreate()
          }}
        >
          <Field label="이름" className="flex-1">
            <TextInput
              value={name}
              placeholder="예: 회원 등급 추가"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Button
            type="submit"
            label="변경 기록 만들기"
            loading={create.isPending}
            disabled={locked || name.trim() === ''}
          />
        </form>
      </div>

      <div className="max-h-72 overflow-y-auto">
        {data?.records.length === 0 && (
          <Text as="p" color="muted">
            변경 기록이 없습니다
          </Text>
        )}
        <List divider>
          {[...(data?.records ?? [])].reverse().map((r) => (
            <RecordRow key={r.file} record={r} />
          ))}
        </List>
      </div>
    </div>
  )
}
