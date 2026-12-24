import { Button, FileTrigger, Text } from '@develma/ui'

/** 파일 하나를 고르는 한 줄 — 단추와 고른 파일 이름. */
export function FileField({
  label = '파일 선택',
  accept,
  isDisabled = false,
  fileName,
  onFile,
}: {
  label?: string
  accept: readonly string[]
  isDisabled?: boolean
  fileName: string | null
  /** 형식이 다른 파일도 온다 — 읽지 못한 까닭은 부르는 쪽이 보인다. */
  onFile: (file: File) => void
}) {
  const pick = ([file]: File[]) => {
    if (file) onFile(file)
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FileTrigger acceptedFileTypes={accept} onSelect={pick} onReject={pick}>
        <Button color="neutral" label={label} disabled={isDisabled} />
      </FileTrigger>
      <Text color="muted" className="wrap-anywhere">
        {fileName ?? accept.join(', ')}
      </Text>
    </div>
  )
}
