import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button, Dialog, Text, type DialogProps } from '@develma/ui'

/** 입력을 받아 만들거나 고치는 대화상자. 하단 단추와 입력 칸의 Enter 가 같은 제출이다. */
export function FormDialog({
  title,
  description,
  size,
  isOpen,
  onOpenChange,
  submitLabel,
  isSubmitDisabled = false,
  isPending = false,
  onSubmit,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  size?: DialogProps['size']
  isOpen: boolean
  onOpenChange: (isOpen: boolean) => void
  submitLabel: string
  isSubmitDisabled?: boolean
  isPending?: boolean
  onSubmit: () => void
  children: ReactNode
}) {
  const formId = useId()
  return (
    <Dialog
      title={title}
      size={size}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      footer={({ close }) => (
        <>
          <Button color="neutral" label="취소" onClick={close} />
          <Button
            type="submit"
            form={formId}
            label={submitLabel}
            loading={isPending}
            disabled={isSubmitDisabled}
          />
        </>
      )}
    >
      <FormBody id={formId} onSubmit={onSubmit}>
        {description !== undefined && (
          <Text as="p" color="muted">
            {description}
          </Text>
        )}
        {children}
      </FormBody>
    </Dialog>
  )
}

function FormBody({
  id,
  onSubmit,
  children,
}: {
  id: string
  onSubmit: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLFormElement>(null)
  // 창 위에 띄운 창에서는 `autoFocus` 가 듣지 않는다(@develma/ui 0.8.0) — 포커스가 창 자체에 남아, 바로 치면
  // 글자가 사라지고 첫 Tab 이 닫기 단추로 간다. 입력칸이 못 받았을 때만 첫 칸으로 옮긴다.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const form = ref.current
      if (!form || form.contains(document.activeElement)) return
      form.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select')?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <form
      ref={ref}
      id={id}
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      {children}
    </form>
  )
}
