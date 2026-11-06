// 일반 설정(screens.md "설정"). 지금은 화면 테마 하나다.
// 회사명·자산번호 양식·알림 수신·권한 관리는 그 단계에서 이 화면에 더한다 — 관리자 칸만 가린다.
import { cookies } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { ThemeToggle } from '@/core/ui/theme-toggle'

export default async function SettingsPage() {
  await requireCtx()
  // 고른 적이 없으면 기본(다크)으로 보인다. layout 이 같은 쿠키로 <html> 을 그린다.
  const theme = (await cookies()).get('theme')?.value === 'light' ? 'light' : 'dark'

  return (
    <section className="settings">
      <header className="settings__head">
        <h1>일반 설정</h1>
      </header>
      <h2 className="settings__sub">화면</h2>
      <div className="settings__row">
        <span className="settings__label">테마</span>
        <ThemeToggle current={theme} />
      </div>
    </section>
  )
}
