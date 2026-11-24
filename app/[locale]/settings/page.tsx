// 일반 설정(screens.md "설정"). 지금은 화면 테마 하나다.
// 받을 알림 · 화면 안내 · 설정 검색과 설명문의 둘째 문장은 U-6 에서 더한다(05-questions U1-2).
import { cookies } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { readTheme } from '@/core/domain/theme'
import { ThemeToggle } from '@/core/ui/theme-toggle'

export default async function SettingsPage() {
  await requireCtx()
  // 고른 적이 없으면 라이트(기본)로 보인다. layout 이 같은 쿠키로 <html> 을 그린다.
  const theme = readTheme((await cookies()).get('theme')?.value) ?? 'light'

  return (
    <section className="settings">
      <header className="settings__head">
        <h1>일반 설정</h1>
        <p>본인 화면에만 적용되는 개인 설정을 관리합니다.</p>
      </header>
      <div className="settings__card">
        <h2 className="settings__sub">
          내 설정 <span className="settings__scope">나에게만 적용</span>
        </h2>
        <div className="settings__row">
          <span className="settings__label">화면 테마</span>
          <ThemeToggle current={theme} />
        </div>
      </div>
    </section>
  )
}
