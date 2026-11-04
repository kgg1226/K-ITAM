// Next.js App Router 의 루트 레이아웃. <html> 과 <body> 는 여기서만 렌더한다.
// app/[locale]/layout.tsx 가 단계 7 에 생기지만 그것은 사이드바만 그리는 <div> 다.
import './globals.css'

export const metadata = { title: '자산 원장' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  )
}
