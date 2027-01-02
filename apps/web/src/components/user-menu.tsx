import { useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LogOut, Settings, ShieldCheck } from 'lucide-react'
import { Button, Menu, MenuItem, MenuSection, MenuSeparator } from '@develma/ui'
import { authClient } from '@/auth/client'
import { useTRPC } from '@/lib/trpc'
import { icon } from '@/components/icon'
import { useMe } from '@/components/require-auth'

export function UserMenu() {
  const me = useMe()
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const logout = useMutation({
    mutationKey: trpc.auth.logout.mutationKey(),
    mutationFn: () => authClient.signOut(),
    onSuccess: async () => {
      await queryClient.clear()
      navigate('/login', { replace: true })
    },
  })

  return (
    <Menu trigger={<Button color="neutral" buttonStyle="plain" label={me.name} />}>
      <MenuSection label={<span className="font-mono">{me.email}</span>}>
        {me.role === 'admin' && (
          <MenuItem href="/admin" icon={icon(ShieldCheck)}>
            관리자
          </MenuItem>
        )}
        <MenuItem href="/settings" icon={icon(Settings)}>
          설정
        </MenuItem>
      </MenuSection>
      <MenuSeparator />
      <MenuItem onAction={() => logout.mutate()} icon={icon(LogOut)}>
        로그아웃
      </MenuItem>
    </Menu>
  )
}
