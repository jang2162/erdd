import '@/styles/globals.css'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { UIProvider } from '@develma/ui'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient } from '@trpc/client'
import { TRPCProvider, trpcLink } from '@/lib/trpc'
import type { AppRouter } from '@erdd/server/src/router.js'
import { router } from '@/routes'

/** `href` 를 받은 `@develma/ui` 부품이 새로 고치지 않고 이동하게 한다. */
const navigate = (path: string) => void router.navigate(path)

function Root() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
      }),
  )
  const [trpcClient] = useState(() => createTRPCClient<AppRouter>({ links: [trpcLink()] }))
  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {/* 크기와 라이트 고정은 index.html 이 갖는다 — 첫 그림부터 맞아야 한다. */}
        <UIProvider navigate={navigate} toastRegion={{ placement: 'top' }}>
          <RouterProvider router={router} />
        </UIProvider>
      </TRPCProvider>
    </QueryClientProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
