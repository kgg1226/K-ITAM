'use client'
import { FailedScreen } from '@/core/ui/error-screen'
import { errorText } from '@/core/locales/ko'
import './globals.css'

// 레이아웃 자체가 실패한 경우의 마지막 오류 경계 — 루트 레이아웃을 대신하므로 <html> · <body> 를 직접 그린다.
// 메뉴를 그릴 수 없어 같은 문구와 [다시 시도] 만 둔다(03-decisions 13-404 · 리뷰 R-357). 오류 내용은 화면에 그리지 않는다.
// [다시 시도] 는 문서를 다시 받는다 — 레이아웃의 서버 조회부터 다시 해야 하기 때문이다
export default function GlobalError() {
  return (
    <html lang="ko">
      <body>
        <title>{`${errorText.failedTitle} · K-ITAM`}</title>
        <div className="error-screen--bare">
          <FailedScreen retry={() => window.location.reload()} />
        </div>
      </body>
    </html>
  )
}
