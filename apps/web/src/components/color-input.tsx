import { useId } from 'react'
import { Text } from '@develma/ui'
import { useDraftInput } from '@/lib/use-draft'

/**
 * 색 고르기. 브라우저의 `<input type="color">` 를 그대로 쓴다 — ui 의 `ColorPicker` 는 색 창을 여는 칸
 * (`opensNativePicker`)만 따로 쓸 수 없어, 바꾸면 팔레트가 함께 붙는다.
 *
 * `readOnly` 를 브라우저가 무시하므로 `disabled` 로 잠근다. 고르는 동안이 아니라 창을 닫고 떠날 때 한 번 알린다.
 */
export function ColorInput({
  label,
  value,
  owner,
  isDisabled,
  onCommit,
}: {
  label: string
  value: string
  /** 고치는 대상의 id. */
  owner: string
  isDisabled: boolean
  onCommit: (color: string) => void
}) {
  const id = useId()
  const input = useDraftInput(value, owner, onCommit)
  return (
    <div className="grid justify-items-start gap-1">
      <label htmlFor={id}>
        <Text weight="medium">{label}</Text>
      </label>
      <input
        id={id}
        type="color"
        className="h-8 w-16 rounded-ui border border-ui-control bg-ui-card p-0.5 outline-offset-2 focus-visible:outline-2 focus-visible:outline-ui-focus"
        {...input}
        disabled={isDisabled}
      />
    </div>
  )
}
