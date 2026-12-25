import { useEffect, useState } from 'react'
import { Banner } from '@develma/ui'
import { formatCount } from '@/lib/format'
import { useEditorStore } from './store.js'

/** 이보다 짧은 끊김은 알리지 않는다. 띄우면 캔버스가 아래로 밀렸다 돌아온다. */
const GRACE_MS = 1000

/** 서버와 끊겼거나 아직 저장하지 못한 편집이 있을 때만 뜬다. 다시 이어지면 저절로 사라진다. */
export function ConnectionBanner() {
  const connected = useEditorStore((s) => s.connected)
  const unsent = useEditorStore((s) => s.unsent)
  const lost = !connected || unsent !== null
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!lost) return
    const timer = setTimeout(() => setShown(true), GRACE_MS)
    return () => {
      clearTimeout(timer)
      setShown(false)
    }
  }, [lost])

  if (!lost || !shown) return null
  return (
    <Banner color="warn" live="polite" className="shrink-0">
      {unsent !== null && unsent > 0
        ? `아직 저장하지 못한 변경이 ${formatCount(unsent)}건 있습니다. 다시 연결되면 저장합니다. 이 창을 닫지 마세요.`
        : '서버와 연결이 끊겼습니다. 다시 연결하는 중입니다.'}
    </Banner>
  )
}
