import { Alert, Button, CopyButton } from '@develma/ui'

/** 새로 만든 복구 코드. 지금만 볼 수 있어 부르는 쪽이 「완료」를 따로 둔다. */
export function RecoveryCodes({ codes }: { codes: readonly string[] }) {
  function save() {
    const url = URL.createObjectURL(
      new Blob([`${window.location.host}\n\n${codes.join('\n')}\n`], { type: 'text/plain' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = 'erdd-recovery-codes.txt'
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <div className="grid gap-4">
      <Alert color="warn" title="지금만 볼 수 있습니다">
        인증 기기를 잃어버렸을 때 이 코드로 로그인합니다. 코드마다 한 번만 쓸 수 있습니다.
      </Alert>
      <ul
        aria-label="복구 코드"
        className="grid grid-cols-[repeat(auto-fill,minmax(17ch,1fr))] gap-x-4 gap-y-1.5 rounded-ui bg-ui-sunken px-3 py-2.5 font-mono text-xs select-all"
      >
        {codes.map((code) => (
          <li key={code} className="whitespace-nowrap">
            {code}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        {/* 다시 볼 수 없는 값이라 복사했다는 표시를 지우지 않는다. */}
        <CopyButton value={codes.join('\n')} copiedDuration={Infinity} />
        <Button color="neutral" label="파일로 저장" onClick={save} />
      </div>
    </div>
  )
}
