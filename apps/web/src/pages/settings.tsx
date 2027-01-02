import { PageHeader } from '@develma/ui'
import { SecurityCards } from './settings-security.js'
import { AccessTokensCard } from './settings-tokens.js'

export function SettingsPage() {
  return (
    <div className="mx-auto grid w-full max-w-md gap-6">
      <PageHeader title="설정" />
      <SecurityCards />
      <AccessTokensCard />
    </div>
  )
}
