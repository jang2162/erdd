import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { Navigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useTRPC } from '@/lib/trpc'
import { useEditorStore } from '@/editor/store'
import { Loading, LoadError } from '@/components/load-state'

export type Me = {
  id: string
  email: string
  name: string
  role: 'admin' | 'user'
  /** 'local'이면 백엔드 없이 파일 위에서 도는 로컬 서버다 — 계정·조직·협업 기능이 없다. */
  mode: 'server' | 'local'
}

const MeContext = createContext<Me | null>(null)

export function useMe(): Me {
  const me = useContext(MeContext)
  if (!me) throw new Error('useMe는 RequireAuth 안에서만 사용할 수 있습니다')
  return me
}

export function RequireAuth({ children, adminOnly }: { children: ReactNode; adminOnly?: boolean }) {
  const trpc = useTRPC()
  const me = useQuery(trpc.auth.me.queryOptions(undefined, { retry: false }))
  const signedOut = me.error?.data?.code === 'UNAUTHORIZED'
  // 열어 둔 창에서 로그인이 끝났으면 보던 모델도 치운다. 다음에 로그인한 사람에게 보이면 안 된다.
  useEffect(() => {
    if (signedOut) useEditorStore.getState().reset()
  }, [signedOut])

  if (me.isPending) {
    return <Loading className="flex min-h-dvh items-center justify-center" />
  }
  if (signedOut) return <Navigate to="/login" replace />
  // 한 번 확인한 뒤의 실패(잠깐 끊김)로는 화면을 걷지 않는다.
  if (me.data === undefined) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <LoadError
          className="w-full max-w-sm"
          message="서버에 연결하지 못했습니다"
          onRetry={() => void me.refetch()}
        />
      </div>
    )
  }
  if (adminOnly && me.data.role !== 'admin') return <Navigate to="/" replace />
  return <MeContext.Provider value={me.data}>{children}</MeContext.Provider>
}

/** 로컬 모드 분기의 단일 진입점. 컴포넌트마다 me.mode를 직접 비교하지 않는다. */
export function useIsLocal(): boolean {
  return useMe().mode === 'local'
}
