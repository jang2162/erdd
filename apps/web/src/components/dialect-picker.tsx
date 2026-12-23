import { Checkbox, CheckboxGroup, Field } from '@develma/ui'
import { DIALECTS, type Dialect } from '@erdd/core'
import { DIALECT_LABEL } from '@/lib/labels'

/** 대상 DB 방언 여럿 고르기. 고른 순서를 지킨다 — 앞의 방언이 내보내기의 기본값이다. */
export function DialectPicker({
  label,
  value,
  onChange,
  errorMessage,
}: {
  label: string
  value: readonly Dialect[]
  onChange: (next: Dialect[]) => void
  errorMessage?: string
}) {
  return (
    <Field
      label={label}
      isInvalid={errorMessage !== undefined}
      errorMessage={errorMessage && <span role="alert">{errorMessage}</span>}
    >
      <CheckboxGroup
        orientation="horizontal"
        className="flex-wrap"
        value={[...value]}
        onChange={(next) => onChange(next as Dialect[])}
      >
        {DIALECTS.map((d) => (
          <Checkbox key={d} value={d}>
            {DIALECT_LABEL[d]}
          </Checkbox>
        ))}
      </CheckboxGroup>
    </Field>
  )
}
