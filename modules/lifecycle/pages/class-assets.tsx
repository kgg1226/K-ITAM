import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { listClassAssets } from '../service'
import { ko } from '../locales/ko'
import { assetHref, assetListHref } from '@/core/ui/links'

/**
 * 분류 상세 — 이 분류의 자산(screens "분류 관리", 정본 `mockup/u12/Ex08-Classes.png`, 03-decisions 13-45). 그 분류와 하위 분류에 붙은
 * 자산 가운데 폐기를 뺀 최근 등록 10건(자산번호 · 이름 · 사용자 · 상태)과 "자산 목록에서 보기"(그 분류 아래 말단 분류들로 거른 목록).
 * 분류 화면(층 0)은 자리(`class.detail`)만 두고, 자산과 사용자 이름은 이 모듈이 자산 목록과 같은 판정으로 그린다.
 * 사용자 칸은 자산 목록처럼 늘 있고, 숨긴 이름은 빈칸이다(본인 자산만 이름이 있다 — 05-questions U4-3).
 */
export default async function ClassAssets({ ctx, locale, subjectId }: PanelProps) {
  if (!subjectId) return null
  const { rows, total, leafIds } = await listClassAssets(ctx, subjectId)
  const href = assetListHref(locale, { classId: leafIds })
  return (
    <section className="side-card class-assets" aria-labelledby="class-assets-title">
      <div className="side-card__head">
        <h2 id="class-assets-title">
          {ko.classAssetsTitle} <span className="side-card__sub">{ko.classAssetsCount(rows.length, total)}</span>
        </h2>
      </div>
      {rows.length === 0 ? (
        <p className="class-assets__empty">{ko.classAssetsEmpty}</p>
      ) : (
        <div className="class-assets__scroll" role="region" aria-labelledby="class-assets-title" tabIndex={0}>
          <table className="class-assets__table">
            <thead>
              <tr>
                <th scope="col">{ko.classAssetsNo}</th>
                <th scope="col">{ko.classAssetsName}</th>
                <th scope="col">{ko.classAssetsHolder}</th>
                <th scope="col">{ko.classAssetsStatus}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="class-assets__no"><Link href={assetHref(locale, r.id)}>{r.assetNo}</Link></td>
                  {/* 칸보다 긴 글은 말줄임 — 전체 글은 title, 누르면 자산 상세(리뷰 R-77 나) */}
                  <td title={r.name}>{r.name}</td>
                  <td title={r.holderName ?? undefined}>{r.holderName ?? ''}</td>
                  <td><span className={`chip chip--${r.opStatus.toLowerCase()}`}>{ko.opStatus[r.opStatus]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="class-assets__note">{ko.classAssetsNote}</p>
      {leafIds.length > 0 && <Link className="class-assets__all" href={href}>{ko.classAssetsAll}</Link>}
    </section>
  )
}
