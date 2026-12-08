import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { won } from '@/core/domain/money-view'
import { softwareHref } from '@/core/ui/links'
import { ReleaseButton } from '@/modules/account/ui'
import { getLeaveAccountCosts } from '../service'
import { ko } from '../locales/ko'

/**
 * 퇴사 정리 상자의 "해제할 계정 n"(조각 `person.leave` order 15, screens "임직원 상세", 03-decisions 13-161 · 13-179, 리뷰 R-68 · R-94).
 * 줄은 account 의 판정 그대로(소프트웨어 · 플랜 · 비활성 꼬리표 · "해제" — 계정 관리와 같은 api, 단추는 `account/ui`)이고, 이 조각은 **월 비용만** 더한다 —
 * `cost.amount` 가 보이는 사람에게 줄마다 "₩12,000/월", 묶음 끝에 합계 두 줄 "해제하면 줄어드는 비용 매월 ₩n" ·
 * "해제해도 나가는 비용 매월 ₩n — 다른 사람에게 할당할 시트"(13-216, 리뷰 R-118). 무료 · 단가 없음은 금액 없이 줄만.
 * 금액을 가진 위 층(층 2)이 그려야 account(층 1)가 cost 를 부르지 않는다(절대 규칙 3). 맡은 것 · 상자 아래 한 줄은 account 의 조각(order 20)이다.
 * 해제할 계정이 없으면 아무것도 그리지 않는다.
 */
export default async function LeaveAccountCosts({ ctx, locale, subjectId }: PanelProps) {
  if (!subjectId) return null
  const d = await getLeaveAccountCosts(ctx, subjectId)
  if (d === null) return null
  return (
    <section className="offboard__group" aria-labelledby="offboard-accounts-title">
      <h3 id="offboard-accounts-title">{ko.leave.title} <span className="offboard__count">{d.accounts.length}</span></h3>
      <ul className="offboard__rows">
        {d.accounts.map((a) => (
          <li key={a.id} className="offboard__row">
            <span className="offboard__main">
              <Link href={softwareHref(locale, a.softwareId)}>{a.softwareName}</Link>
              {a.planName && <span className="offboard__name">{a.planName}</span>}
            </span>
            {a.suspended && <span className="tag">{ko.accountStatus.SUSPENDED}</span>}
            {a.monthlyKrw !== undefined && <span className="offboard__cost">{ko.leave.perMonth(won(a.monthlyKrw))}</span>}
            {a.canRelease && <ReleaseButton id={a.id} version={a.version} label={`${a.softwareName} ${ko.leave.release}`} />}
          </li>
        ))}
      </ul>
      {/* 합계 두 줄(13-216) — 나누기는 service 가 했다. 0 인 줄은 칸이 없어 그리지 않는다 */}
      {d.reduceKrw !== undefined && <p className="offboard__total">{ko.leave.reduce(won(d.reduceKrw))}</p>}
      {d.keepKrw !== undefined && <p className="offboard__total">{ko.leave.keep(won(d.keepKrw))}</p>}
    </section>
  )
}
