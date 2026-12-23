import { resolveCustomValue, type CustomField, type Warning } from '@erdd/core'
import { Badge, Checkbox, Field, NativeSelect, Text, TextInput } from '@develma/ui'
import { useDraftInput } from '@/lib/use-draft'

/**
 * 커스텀 항목 값 입력. 테이블 영역과 컬럼 행에서 함께 쓴다.
 * 미입력(키 없음)은 정의 기본값으로 해석해 보여주고, 값 커밋은 항상 문자열이다
 * (불리언은 'true'/'false'). 빈 문자열을 커밋하면 호출부가 키를 지워 미입력으로 되돌린다.
 */
export function CustomFieldsSection(props: {
  /** 값을 갖는 테이블이나 컬럼의 id. */
  owner: string
  fields: CustomField[]
  values: Record<string, string>
  warnings: Warning[]
  /** 편집 권한(store의 canEdit). 부모(edit-panel 등)가 prop으로 내려준다 — 이 컴포넌트는 store를 직접 읽지 않는다. */
  canEdit: boolean
  onChange: (fieldId: string, value: string) => void
}) {
  if (props.fields.length === 0) return null
  const entity = { custom: props.values }
  const hasRequiredWarning = props.warnings.some((w) => w.kind === 'custom-required')

  return (
    <div className="grid gap-2 rounded-ui border border-dashed border-ui-control p-2">
      <div className="flex items-center gap-1.5">
        <Text size="sm" weight="semibold" color="muted">
          커스텀 항목
        </Text>
        {hasRequiredWarning && <Badge color="warn">필수</Badge>}
      </div>
      {props.fields.map((f) => {
        const value = resolveCustomValue(entity, f)
        if (f.type === 'boolean') {
          return (
            <Checkbox
              key={f.id}
              isSelected={value === 'true'}
              isDisabled={!props.canEdit}
              onChange={(on) => props.onChange(f.id, on ? 'true' : 'false')}
            >
              {f.name}
            </Checkbox>
          )
        }
        if (f.type === 'select') {
          // 정의에서 사라진 선택지를 값으로 갖고 있으면 비활성 옵션으로 남겨 값 유실을 막는다
          const orphan = value !== '' && !f.options.includes(value)
          return (
            <Field key={f.id} label={f.name} isRequired={f.required}>
              <NativeSelect
                value={value}
                disabled={!props.canEdit}
                onChange={(e) => props.onChange(f.id, e.target.value)}
              >
                <option value="">선택 안 함</option>
                {f.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
                {orphan && (
                  <option value={value} disabled>
                    {value} (삭제된 선택지)
                  </option>
                )}
              </NativeSelect>
            </Field>
          )
        }
        return (
          <Field key={f.id} label={f.name} isRequired={f.required}>
            <TextValue
              owner={props.owner}
              value={value}
              canEdit={props.canEdit}
              onCommit={(next) => props.onChange(f.id, next)}
            />
          </Field>
        )
      })}
    </div>
  )
}

function TextValue(props: {
  owner: string
  value: string
  canEdit: boolean
  onCommit: (value: string) => void
}) {
  const input = useDraftInput(props.value, props.owner, props.onCommit)
  return <TextInput {...input} readonly={!props.canEdit} />
}
