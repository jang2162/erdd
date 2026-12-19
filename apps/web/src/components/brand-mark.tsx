import logo from '@/assets/logo-light.svg'
import { cn } from '@/lib/utils'

/**
 * 마크와 이름이 한 그림인 로고. `alt` 가 감싸는 링크의 접근성 이름이 되므로 링크에 `aria-label` 을
 * 따로 주지 않는다. 최소 높이가 24px 이라 `h-6` 보다 줄이지 않는다.
 */
export function BrandWordmark({ className }: { className?: string }) {
  return <img src={logo} alt="ERDD" className={cn('h-6 w-auto', className)} />
}
