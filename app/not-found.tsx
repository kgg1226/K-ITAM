import { NotFoundScreen } from '@/core/ui/error-screen'
import { errorText } from '@/core/locales/ko'

// 언어 레이아웃 밖의 404(지원하지 않는 언어 — 대개 proxy.ts 가 먼저 텍스트로 답한다). 메뉴 없이 같은 문구다(13-404 · 리뷰 R-357)
export const metadata = { title: errorText.notFoundTitle }

export default function RootNotFound() {
  return <div className="error-screen--bare"><NotFoundScreen /></div>
}
