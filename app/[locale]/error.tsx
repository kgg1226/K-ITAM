'use client'
import { startTransition } from 'react'
import { useRouter } from 'next/navigation'
import { FailedScreen } from '@/core/ui/error-screen'
import { errorText } from '@/core/locales/ko'

// 화면을 조회하지 못함(500, 03-decisions 13-404 · 리뷰 R-357) — [locale]/layout.tsx 안의 오류 경계라 메뉴와 위쪽 줄이 남는다.
// 오류 내용은 화면에 그리지 않는다(서버 로그에만). [다시 시도] 는 서버 화면을 다시 조회한 뒤 경계를 초기화한다 —
// reset() 만 부르면 클라이언트만 다시 그려 같은 오류가 그대로 남는다
export default function ScreenError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter()
  return (
    <>
      <title>{`${errorText.failedTitle} · K-ITAM`}</title>
      <FailedScreen retry={() => startTransition(() => { router.refresh(); reset() })} />
    </>
  )
}
