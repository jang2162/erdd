import { useId, type ReactNode } from 'react'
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
      <form
        id={formId}
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit()
        }}
      >
        {description !== undefined && (
          <Text as="p" color="muted">
            {description}
          </Text>
        )}
        {children}
      </form>
    </Dialog>
  )
}
