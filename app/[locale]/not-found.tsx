import { NotFoundScreen } from '@/core/ui/error-screen'
import { errorText } from '@/core/locales/ko'

// 언어 아래의 404 — 없는 주소 · 삭제된 항목 · 권한이 없는 화면 · 꺼진 기능(03-decisions 13-404 · 리뷰 R-357).
// 이 파일은 [locale]/layout.tsx 안에서 그려지므로 메뉴와 위쪽 줄이 남는다. 상태 코드는 404 그대로다.
// 탭 제목: 화면 파일이 notFound() 를 부르면 그 화면의 metadata(예 "직무 및 보안 등급")가 남는다. 권한이 없는 화면과
// 없는 주소가 탭 제목으로 구분되면 화면의 존재가 드러나므로(13-404) `<title>` 을 직접 그려 덮는다
export const metadata = { title: errorText.notFoundTitle }

export default function NotFound() {
  return (
    <>
      <title>{`${errorText.notFoundTitle} · K-ITAM`}</title>
      <NotFoundScreen />
    </>
  )
}
