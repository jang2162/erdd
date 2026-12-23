import { useRef } from 'react'
import { Button, Text } from '@develma/ui'

/**
 * 파일 하나를 고르는 한 줄 — 단추와 고른 파일 이름.
 *
 * TODO(develma-ui): `FileUpload` 가 한 줄 꼴과 「같은 파일 다시 고르기」를 지원하면 바꾼다. 0.8.0 은 큰 끌어놓기
 * 칸뿐이고, 고른 목록을 부품이 쥔다. 여기서는 고칠 때마다 같은 파일을 다시 고르므로 값을 바로 비워야 한다 —
 * 비우지 않으면 브라우저가 같은 파일에 `change` 를 내지 않는다.
 */
export function FileField({
  label = '파일 선택',
  accept,
  isDisabled = false,
  fileName,
  onFile,
}: {
  label?: string
  accept: string
  isDisabled?: boolean
  fileName: string | null
  onFile: (file: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        color="neutral"
        label={label}
        disabled={isDisabled}
        onClick={() => input.current?.click()}
      />
      <Text color="muted" className="wrap-anywhere">
        {fileName ?? accept.replaceAll(',', ', ')}
      </Text>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={label}
        accept={accept}
        disabled={isDisabled}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    </div>
  )
}
