import { useState } from 'react'
import { Checkbox, Field, NativeSelect, Text, TextInput, useConfirm } from '@develma/ui'
import { customFieldUsageCount, customOptionUsageCount, type CustomField } from '@erdd/core'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { newId } from './uid.js'
import { createCustomField, updateCustomField } from './custom-field-edits.js'
import { formatCount } from '@/lib/format'
import { FormDialog } from '@/components/form-dialog'

const TARGET_LABEL = { table: '테이블', column: '컬럼' } as const
const TYPE_LABEL = { text: '텍스트', boolean: '불리언', select: '선택형' } as const

/**
 * "커스텀 항목" 패널의 추가/수정 폼.
 * 타입·대상은 생성 시에만 고를 수 있다(변경 불허 — 삭제 후 재생성).
 * 불리언은 체크박스라 "미입력"이 없으므로 필수 옵션을 잠근다.
 * 모든 입력은 컨트롤드 state로 즉시 캡처되고, 저장 시 그 state에서 뽑은 const만 producer에 넘긴다.
 */
export function CustomFieldEditDialog({
  projectId,
  field,
  open,
  onOpenChange,
}: {
  projectId: string
  field: CustomField | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const model = useEditorStore((s) => s.model)
  const mutate = useModelMutation(projectId)
  const confirm = useConfirm()

  const [name, setName] = useState(field?.name ?? '')
  const [target, setTarget] = useState<CustomField['target']>(field?.target ?? 'column')
  const [type, setType] = useState<CustomField['type']>(field?.type ?? 'text')
  const [required, setRequired] = useState(field?.required ?? false)
  const [defaultValue, setDefaultValue] = useState(field?.defaultValue ?? '')
  const [optionsText, setOptionsText] = useState(field?.options.join(', ') ?? '')

  const isEdit = field !== null
  const nameInvalid = name.trim() === ''
  const requiredLocked = type === 'boolean'

  // 저장 시점의 파생값이 아니라 현재 폼 state에서 계산 — disabled와 안내 문구가 항상 같은 값을 본다.
  const trimmedDefault = defaultValue.trim()
  const parsedOptions =
    type === 'select'
      ? [
          ...new Set(
            optionsText
              .split(',')
              .map((v) => v.trim())
              .filter((v) => v !== ''),
          ),
        ]
      : []
  const selectOptionsEmpty = type === 'select' && parsedOptions.length === 0
  const selectDefaultInvalid =
    type === 'select' && trimmedDefault !== '' && !parsedOptions.includes(trimmedDefault)
  const booleanDefaultInvalid =
    type === 'boolean' &&
    trimmedDefault !== '' &&
    trimmedDefault !== 'true' &&
    trimmedDefault !== 'false'
  const saveDisabled =
    nameInvalid || selectOptionsEmpty || selectDefaultInvalid || booleanDefaultInvalid

  const onSave = async () => {
    const trimmedName = name.trim()
    if (saveDisabled) return
    const nextOptions = parsedOptions
    const nextRequired = requiredLocked ? false : required

    if (!isEdit) {
      const id = newId()
      void mutate(
        (m) =>
          createCustomField(m, {
            id,
            name: trimmedName,
            target,
            type,
            options: nextOptions,
            required: nextRequired,
            defaultValue: trimmedDefault === '' ? null : trimmedDefault,
            origin: null,
          }),
        { summary: '커스텀 항목 추가' },
      )
      onOpenChange(false)
      return
    }

    // 선택지를 지우면 그 값을 쓰던 엔티티가 생긴다 — 값은 유지되지만 사용자에게 알린다.
    const fieldId = field.id
    const removed = field.options.filter((o) => !nextOptions.includes(o))
    const affected = removed.reduce((sum, o) => sum + customOptionUsageCount(model, fieldId, o), 0)
    if (
      affected > 0 &&
      !(await confirm({
        title: '쓰이는 선택지를 삭제할까요?',
        description: `삭제하는 선택지를 ${formatCount(affected)}곳에서 사용 중입니다. 이미 입력한 값은 유지됩니다.`,
        confirmLabel: '저장',
      }))
    ) {
      return
    }
    void mutate(
      (m) =>
        updateCustomField(m, fieldId, {
          name: trimmedName,
          options: nextOptions,
          required: nextRequired,
          defaultValue: trimmedDefault === '' ? null : trimmedDefault,
        }),
      { summary: '커스텀 항목 수정' },
    )
    onOpenChange(false)
  }

  return (
    <FormDialog
      title={isEdit ? '커스텀 항목 수정' : '커스텀 항목 추가'}
      size="lg"
      isOpen={open}
      onOpenChange={onOpenChange}
      submitLabel="저장"
      isSubmitDisabled={saveDisabled}
      onSubmit={() => void onSave()}
    >
      <Field label="이름" isRequired>
        <TextInput
          autoFocus
          value={name}
          placeholder="예: 개인정보여부"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="grid gap-1">
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="적용 대상">
            <NativeSelect
              disabled={isEdit}
              value={target}
              onChange={(e) => setTarget(e.target.value as CustomField['target'])}
            >
              {(['table', 'column'] as const).map((t) => (
                <option key={t} value={t}>
                  {TARGET_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="타입">
            <NativeSelect
              disabled={isEdit}
              value={type}
              onChange={(e) => setType(e.target.value as CustomField['type'])}
            >
              {(['text', 'boolean', 'select'] as const).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {isEdit && (
          <Text as="p" size="xs" color="muted">
            타입과 적용 대상은 변경할 수 없습니다. 바꾸려면 삭제 후 다시 만드세요.
          </Text>
        )}
      </div>
      {type === 'select' && (
        <Field
          label="선택지 (쉼표로 구분)"
          isRequired
          isInvalid={selectOptionsEmpty}
          errorMessage="선택형은 선택지를 하나 이상 입력해야 합니다"
        >
          <TextInput
            value={optionsText}
            placeholder="예: 없음, AES256, SHA256"
            onChange={(e) => setOptionsText(e.target.value)}
          />
        </Field>
      )}
      <Field
        label="기본값"
        isInvalid={selectDefaultInvalid || booleanDefaultInvalid}
        errorMessage={
          selectDefaultInvalid
            ? '기본값은 선택지 중 하나여야 합니다'
            : '불리언 기본값은 true 또는 false여야 합니다'
        }
      >
        <TextInput
          value={defaultValue}
          placeholder={
            type === 'boolean' ? 'true 또는 false' : '값을 입력하지 않은 항목에 쓰입니다'
          }
          onChange={(e) => setDefaultValue(e.target.value)}
        />
      </Field>
      <div className="grid gap-1">
        <Checkbox
          isSelected={required && !requiredLocked}
          isDisabled={requiredLocked}
          onChange={setRequired}
        >
          필수 (미입력 시 경고)
        </Checkbox>
        {requiredLocked && (
          <Text as="p" size="xs" color="muted">
            불리언은 항상 값이 있으므로 필수로 지정할 수 없습니다.
          </Text>
        )}
      </div>
      {isEdit && customFieldUsageCount(model, field.id) > 0 && (
        <Text as="p" size="xs" color="muted">
          현재 {formatCount(customFieldUsageCount(model, field.id))}곳에서 값을 사용 중입니다.
        </Text>
      )}
    </FormDialog>
  )
}
