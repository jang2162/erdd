import { IconButton } from '@develma/ui'
import { ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react'
import { icon } from '@/components/icon'

type ActionButtonProps = { label: string; isDisabled?: boolean; onClick: () => void }

/** 목록 줄 끝의 작은 단추들. 이름에는 무엇을 하는지와 함께 대상(`회원 편집`)을 적는다. */
export function EditButton({ label, isDisabled, onClick }: ActionButtonProps) {
  return (
    <IconButton
      size="sm"
      label={label}
      icon={icon(Pencil)}
      disabled={isDisabled}
      onClick={onClick}
    />
  )
}

export function DeleteButton({ label, isDisabled, onClick }: ActionButtonProps) {
  return (
    <IconButton
      size="sm"
      color="danger"
      buttonStyle="plain"
      label={label}
      icon={icon(Trash2)}
      disabled={isDisabled}
      onClick={onClick}
    />
  )
}

export function MoveButton({
  direction,
  ...props
}: ActionButtonProps & { direction: 'up' | 'down' }) {
  return (
    <IconButton
      size="sm"
      label={props.label}
      icon={icon(direction === 'up' ? ChevronUp : ChevronDown)}
      disabled={props.isDisabled}
      onClick={props.onClick}
    />
  )
}
