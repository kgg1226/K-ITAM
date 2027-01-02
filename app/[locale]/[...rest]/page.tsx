import { notFound } from 'next/navigation'
import { errorText } from '@/core/locales/ko'

// 등록되지 않은 주소와 꺼진 기능의 주소(proxy.ts 가 `/{locale}/__feature-off` 로 돌린다)도 메뉴 안의 404 화면으로 그린다
// (03-decisions 13-404 · 리뷰 R-357). 이 경로가 없으면 루트의 404 가 레이아웃 밖에서 그려져 메뉴가 사라진다
export const metadata = { title: errorText.notFoundTitle }

export default function UnknownPage() {
  notFound()
}
