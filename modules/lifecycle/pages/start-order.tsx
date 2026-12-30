import Link from 'next/link'
import type { StartOrderView } from '@/core/slots'
import { START_ORDER_GUIDE } from '@/core/domain/start-order'
import { StartOrderHide } from './start-order-hide'
import { StartOrderGuide } from './start-order-guide'
import { ko } from '../locales/ko'

const t = ko.startOrder

/**
 * 대시보드 "시작 순서" 카드(screens/lifecycle-dashboard "시작 순서", flows/core-common 49, 03-decisions 13-396 ① · 리뷰 R-342,
 * 기준 그림 `docs/design/mockup/first-30min-1230/1-start-order.png`). 단계 · 완료 여부는 core 의 `startOrderOf` 가 모듈 등록(`guideSteps`)에서 모아 준다 —
 * 이 카드는 그리기만 한다. 가져오기 화면의 진행 단계(`StepList`)처럼 번호 원이 있는 순서 목록이고, 완료한 단계는 번호 대신 청록 체크와 숨은 글 "완료".
 * **주 버튼은 다음 단계 하나**, 나머지는 보조 버튼. 720px 이하는 세로 목록(보조 글자 숨김).
 */
export function StartOrder({ view, locale }: { view: StartOrderView; locale: string }) {
  return (
    <section className="start-order" aria-labelledby="start-order-title">
      <header className="start-order__head">
        <h2 id="start-order-title" className="start-order__title">{t.title}</h2>
        <span className="start-order__count">{t.progress(view.done, view.steps.length)}</span>
        <StartOrderGuide label={t.guide} />
        <StartOrderHide guideKey={START_ORDER_GUIDE} label={t.hide} failed={t.failed} />
      </header>
      <ol className="start-order__steps">
        {view.steps.map((s, i) => (
          <li key={s.id} className={s.done ? 'is-done' : i === view.next ? 'is-next' : undefined}>
            <span className="start-order__mark" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
            <span className="start-order__name">{s.label}{s.done && <span className="sr-only"> · {t.done}</span>}</span>
            <span className="start-order__sub">{s.sub}</span>
            <Link className={`btn btn--sm${i === view.next ? ' btn--primary' : ''}`} href={`/${locale}${s.href}`} aria-label={s.buttonName}>{s.button}</Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
