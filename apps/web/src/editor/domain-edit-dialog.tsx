import { useState } from 'react'
import { Field, TextInput, Textarea, useConfirm } from '@develma/ui'
import { DIALECTS, type Dialect, type Domain } from '@erdd/core'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { newId } from './uid.js'
import { createDomain, updateDomain, usageOf } from './domain-edits.js'
import { DIALECT_LABEL } from '@/lib/labels'
import { formatCount } from '@/lib/format'
import { FormDialog } from '@/components/form-dialog'

type DialectText = Record<Dialect, string>

const EMPTY_DIALECT_TEXT: DialectText = { postgresql: '', mysql: '', oracle: '', mssql: '' }

function toDialectText(domain: Domain | null): DialectText {
  if (!domain) return EMPTY_DIALECT_TEXT
  return {
    postgresql: domain.dialectTypes.postgresql ?? '',
    mysql: domain.dialectTypes.mysql ?? '',
    oracle: domain.dialectTypes.oracle ?? '',
    mssql: domain.dialectTypes.mssql ?? '',
  }
}

/**
 * "도메인" 패널의 추가/수정 폼.
 * 신규는 확인 없이 단일 `createDomain` mutation. 수정은 라이브 해석(resolveColumn)이라
 * 영향받는 컬럼 수(usageOf)가 있으면 확인 후 단일 `updateDomain` mutation으로 반영한다(별도 적용 액션 없음).
 * 모든 입력값은 컨트롤드 state로 즉시 캡처되고, 저장 시 그 state에서 뽑은 const만 producer에 넘긴다
 * (producer 안에서 이벤트 값을 lazy read하지 않는다).
 */
export function DomainEditDialog({
  projectId,
  domain,
  open,
  onOpenChange,
}: {
  projectId: string
  domain: Domain | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const model = useEditorStore((s) => s.model)
  const mutate = useModelMutation(projectId)
  const confirm = useConfirm()

  const [name, setName] = useState(domain?.name ?? '')
  const [category, setCategory] = useState(domain?.category ?? '')
  const [logicalType, setLogicalType] = useState(domain?.logicalType ?? '')
  const [dialectTypes, setDialectTypes] = useState<DialectText>(toDialectText(domain))
  const [defaultValue, setDefaultValue] = useState(domain?.defaultValue ?? '')
  const [allowedValuesText, setAllowedValuesText] = useState(domain?.allowedValues.join(', ') ?? '')
  const [description, setDescription] = useState(domain?.description ?? '')

  const nameInvalid = name.trim() === ''
  const logicalTypeInvalid = logicalType.trim() === ''

  const onSave = async () => {
    // producer 진입 전 즉시 캡처(state는 이미 각 onChange에서 캡처됐으므로, 여기서는 그 state를
    // 정규화한 const만 만든다 — producer 클로저 안에서 입력 상태를 다시 읽지 않는다).
    const trimmedName = name.trim()
    if (trimmedName === '') return
    const trimmedLogicalType = logicalType.trim()
    if (trimmedLogicalType === '') return
    const trimmedCategory = category.trim()
    const nextDialectTypes = {
      postgresql: dialectTypes.postgresql.trim() === '' ? null : dialectTypes.postgresql.trim(),
      mysql: dialectTypes.mysql.trim() === '' ? null : dialectTypes.mysql.trim(),
      oracle: dialectTypes.oracle.trim() === '' ? null : dialectTypes.oracle.trim(),
      mssql: dialectTypes.mssql.trim() === '' ? null : dialectTypes.mssql.trim(),
    }
    const trimmedDefaultValue = defaultValue.trim()
    const nextAllowedValues = allowedValuesText
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v !== '')
    const trimmedDescription = description.trim()

    if (domain === null) {
      const id = newId()
      void mutate(
        (m) =>
          createDomain(m, {
            id,
            name: trimmedName,
            category: trimmedCategory === '' ? null : trimmedCategory,
            logicalType: trimmedLogicalType,
            dialectTypes: nextDialectTypes,
            defaultValue: trimmedDefaultValue === '' ? null : trimmedDefaultValue,
            allowedValues: nextAllowedValues,
            description: trimmedDescription === '' ? null : trimmedDescription,
            origin: null,
          }),
        { summary: '도메인 추가' },
      )
      onOpenChange(false)
      return
    }

    const domainId = domain.id
    const affected = usageOf(model, domainId).length
    if (
      affected > 0 &&
      !(await confirm({
        title: `${formatCount(affected)}개 컬럼에 영향을 줍니다`,
        description: '이 도메인을 쓰는 컬럼의 타입·기본값·허용값이 함께 바뀝니다. 계속할까요?',
        confirmLabel: '저장',
      }))
    )
      return
    void mutate(
      (m) =>
        updateDomain(m, domainId, {
          name: trimmedName,
          category: trimmedCategory === '' ? null : trimmedCategory,
          logicalType: trimmedLogicalType,
          dialectTypes: nextDialectTypes,
          defaultValue: trimmedDefaultValue === '' ? null : trimmedDefaultValue,
          allowedValues: nextAllowedValues,
          description: trimmedDescription === '' ? null : trimmedDescription,
        }),
      { summary: '도메인 수정' },
    )
    onOpenChange(false)
  }

  return (
    <FormDialog
      title={domain === null ? '도메인 추가' : '도메인 수정'}
      size="lg"
      isOpen={open}
      onOpenChange={onOpenChange}
      submitLabel="저장"
      isSubmitDisabled={nameInvalid || logicalTypeInvalid}
      onSubmit={() => void onSave()}
    >
      <Field label="이름" isRequired>
        <TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="분류">
        <TextInput
          value={category}
          placeholder="예: 금액, 상태코드"
          onChange={(e) => setCategory(e.target.value)}
        />
      </Field>
      <Field label="논리 타입" isRequired>
        <TextInput
          className="font-mono"
          value={logicalType}
          placeholder="예: DECIMAL(15)"
          onChange={(e) => setLogicalType(e.target.value)}
        />
      </Field>
      <div className="grid gap-2 sm:grid-cols-2">
        {DIALECTS.map((d) => (
          <Field key={d} label={`${DIALECT_LABEL[d]} 물리 타입`}>
            <TextInput
              className="font-mono"
              value={dialectTypes[d]}
              onChange={(e) => {
                const v = e.target.value
                setDialectTypes((prev) => ({ ...prev, [d]: v }))
              }}
            />
          </Field>
        ))}
      </div>
      <Field label="기본값">
        <TextInput value={defaultValue} onChange={(e) => setDefaultValue(e.target.value)} />
      </Field>
      <Field label="허용값 (쉼표로 구분)">
        <TextInput
          value={allowedValuesText}
          placeholder="예: ACTIVE, INACTIVE"
          onChange={(e) => setAllowedValuesText(e.target.value)}
        />
      </Field>
      <Field label="설명">
        <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
    </FormDialog>
  )
}
