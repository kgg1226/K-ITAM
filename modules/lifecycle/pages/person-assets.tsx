import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { listPersonAssets } from '../service'
import { ko } from '../locales/ko'
import { assetHref } from '@/core/ui/links'

/**
 * 임직원 상세 — 보유 자산(screens.md "임직원 상세", 단계 U-8). 자산번호 · 이름 · 할당일. 자산 사용자가 보이지 않는 사람에게는
 * 조각째 없다(05-questions U8-4 (가)) — 관리 책임자는 자기가 맡은 자산만 본다.
 */
export default async function PersonAssets({ ctx, locale, subjectId }: PanelProps) {
  if (!subjectId) return null
  const rows = await listPersonAssets(ctx, subjectId)
  if (rows === null) return null
  return (
    <section className="person-card" aria-labelledby="person-assets-title">
      <h2 id="person-assets-title">{ko.personAssetsTitle} <span className="person-card__count">{ko.personAssetsCount(rows.length)}</span></h2>
      {rows.length === 0 ? (
        <p className="person-card__empty">{ko.personAssetsEmpty}</p>
      ) : (
        <div className="person-card__scroll">
          <table className="person-card__table">
            <thead>
              <tr><th scope="col">{ko.personAssetsNo}</th><th scope="col">{ko.personAssetsName}</th><th scope="col">{ko.personAssetsOn}</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="person-card__mono"><Link href={assetHref(locale, r.id)}>{r.assetNo}</Link></td>
                  <td>{r.name}</td>
                  <td className="person-card__mono">{showDate(r.assignedOn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
