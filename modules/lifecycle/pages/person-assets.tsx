import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { getPersonAssets } from '../service'
import { ko } from '../locales/ko'
import { assetHref } from '@/core/ui/links'
import { LeaveAssetButton } from './leave-asset-button'
import { PersonAssign } from './person-assign'

/**
 * 임직원 상세 — 보유 자산(screens/directory "임직원 상세", 단계 U-8 · 03-decisions 13-394 ① · 리뷰 R-339). 열은 자산번호 · 이름 · 동작이고
 * 할당일은 이름 아래 보조 글자다. 사용 중이고 수정할 수 있는 자산은 줄 끝 [회수 접수](퇴사 정리 상자와 같은 단추), 사용 중이 아니면 상태 태그.
 * 본인 상세에서 [회수 접수] 가 없는 줄은 위 층 모듈이 등록한 동작(사고 신고, 13-408 · 리뷰 R-361) 링크를 상태 태그 아래에 둔다 — core 가 골라 준 이름 · 주소만 받는다.
 * 표 아래 [자산 할당] 구획(접힘). 자산 사용자가 보이지 않는 사람에게는 조각째 없다(05-questions U8-4 (가)) — 관리 책임자는 맡은 자산만 본다.
 * 회수 뒤 줄의 단추가 태그로 바뀌므로 초점은 구역 제목으로 옮긴다(`data-focus-region` · `data-focus-title`).
 */
export default async function PersonAssets({ ctx, locale, subjectId }: PanelProps) {
  if (!subjectId) return null
  const d = await getPersonAssets(ctx, subjectId)
  if (d === null) return null
  const { rows } = d
  return (
    <section className="person-card" aria-labelledby="person-assets-title" data-focus-region>
      <h2 id="person-assets-title" tabIndex={-1} data-focus-title>
        {ko.personAssetsTitle} <span className="person-card__count">{ko.personAssetsCount(rows.length)}</span>
      </h2>
      {rows.length === 0 ? (
        <p className="person-card__empty">{ko.personAssetsEmpty}</p>
      ) : (
        <div className="person-card__scroll">
          <table className="person-card__table person-assets">
            <thead>
              <tr>
                <th scope="col">{ko.personAssetsNo}</th>
                <th scope="col">{ko.personAssetsName}</th>
                <th scope="col"><span className="sr-only">{ko.personAssetsAct}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="person-card__mono">
                    <Link id={`person-asset-${r.id}`} href={assetHref(locale, r.id)}>{r.assetNo}</Link>
                  </td>
                  <td>
                    {r.name}
                    {r.assignedOn && <span className="person-assets__on tnum">{ko.personAssetsOnLine(showDate(r.assignedOn))}</span>}
                  </td>
                  <td className="person-assets__act">
                    {r.returnable
                      ? <LeaveAssetButton assetId={r.id} send={{ action: 'RETURN' }} labelledBy={`person-asset-${r.id}`} />
                      : (
                        <span className="person-assets__stack">
                          {r.opStatus !== 'IN_USE' && <span className="tag">{ko.opStatus[r.opStatus]}</span>}
                          {r.act && (
                            // 이름은 "사고 신고 {자산번호}" — 같은 버튼이 여러 줄에 있어도 구분해 들린다
                            <Link
                              id={`person-act-${r.id}`}
                              className="btn btn--sm"
                              href={`/${locale}${r.act.href}`}
                              aria-labelledby={`person-act-${r.id} person-asset-${r.id}`}
                            >
                              {r.act.label}
                            </Link>
                          )}
                        </span>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d.canAssign && <PersonAssign personId={subjectId} />}
    </section>
  )
}
