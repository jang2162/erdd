import { useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LogOut, Settings, ShieldCheck } from 'lucide-react'
import { Button, Icon, Menu, MenuItem, MenuSection, MenuSeparator } from '@develma/ui'
import { useTRPC } from '@/lib/trpc'
import { useMe } from '@/components/require-auth'

export function UserMenu() {
  const me = useMe()
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const logout = useMutation(
    trpc.auth.logout.mutationOptions({
      onSuccess: async () => {
        await queryClient.clear()
        navigate('/login', { replace: true })
      },
    }),
  )

  return (
    <Menu trigger={<Button color="neutral" buttonStyle="plain" label={me.name} />}>
      <MenuSection label={<span className="font-mono">{me.email}</span>}>
        {me.role === 'admin' && (
          <MenuItem
            href="/admin"
            icon={
              <Icon>
                <ShieldCheck />
              </Icon>
            }
          >
            관리자
          </MenuItem>
        )}
        <MenuItem
          href="/settings"
          icon={
            <Icon>
              <Settings />
            </Icon>
          }
        >
          설정
        </MenuItem>
      </MenuSection>
      <MenuSeparator />
      <MenuItem
        onAction={() => logout.mutate()}
        icon={
          <Icon>
            <LogOut />
          </Icon>
        }
      >
        로그아웃
      </MenuItem>
    </Menu>
  )
}
