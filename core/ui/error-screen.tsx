import { errorText } from '@/core/locales/ko'
import { PageHead } from './page-head'

/**
 * **오류 화면 한 곳**(docs/screens/core-login.md "오류 화면", 03-decisions 13-404 · 리뷰 R-357, 04-ui "오류 화면은 한 곳에서").
 * 메뉴와 위쪽 줄은 레이아웃이 그대로 그리고, 본문에는 제목과 설명 한 줄만 둔다. 그림 · 오류 코드 · [대시보드로 이동] 은 두지 않는다.
 * 404 의 네 경우(없는 주소 · 삭제된 항목 · 권한이 없는 화면 · 꺼진 기능)는 이 한 문구다 — 구분하면 대상의 존재 여부가 노출된다
 */
export function NotFoundScreen() {
  return (
    <div className="error-screen">
      <PageHead title={errorText.notFoundTitle} desc={errorText.notFoundDesc} />
    </div>
  )
}

/** 500 — 화면을 조회하지 못했다. [다시 시도] 는 보조 버튼이고, 누르는 동작은 부르는 쪽(클라이언트 오류 경계)이 넘긴다 */
export function FailedScreen({ retry }: { retry: () => void }) {
  return (
    <div className="error-screen">
      <PageHead title={errorText.failedTitle} desc={errorText.failedDesc}>
        <button type="button" className="btn error-screen__retry" onClick={retry}>{errorText.retry}</button>
      </PageHead>
    </div>
  )
}
