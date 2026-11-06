// Next.js App Router 의 루트 레이아웃. <html> 과 <body> 는 여기서만 렌더한다.
import { cookies } from 'next/headers'
import './globals.css'

export const metadata = { title: '자산 원장' }

/** 쿠키에 적힌 값만 믿는다. 아무 문자열이나 data-theme 에 그대로 넣지 않는다. */
function readTheme(v: string | undefined): 'dark' | 'light' | undefined {
  return v === 'dark' || v === 'light' ? v : undefined
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Next 16 에서 cookies() 는 await 한다.
  const theme = readTheme((await cookies()).get('theme')?.value)
  return (
    <html lang="ko" data-theme={theme}>
      <body>{children}</body>
    </html>
  )
}
