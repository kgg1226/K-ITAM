// Next.js App Router 의 루트 레이아웃. <html> 과 <body> 는 여기서만 렌더한다.
import { cookies } from 'next/headers'
import { readTheme } from '@/core/domain/theme'
import './globals.css'

// 사용자에게 보이는 이름이다. 저장소 · 코드 · 문서 · 시연 주소와 같은 이름 K-ITAM(03-decisions 13-132 — U-4 를 바꿈).
export const metadata = { title: 'K-ITAM' }

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Next 16 에서 cookies() 는 await 한다. 쿠키가 없으면 data-theme 을 그리지 않는다 — 라이트다.
  const theme = readTheme((await cookies()).get('theme')?.value)
  return (
    <html lang="ko" data-theme={theme}>
      <body>{children}</body>
    </html>
  )
}
