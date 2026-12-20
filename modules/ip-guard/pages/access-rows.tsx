import Link from 'next/link'
import { showDate } from '@/core/ui/date'
import { assetHref, personHref } from '@/core/ui/links'
import type { AccessRowDto } from '../dto'
import { ko } from '../locales/ko'
import { AccessReview } from './access-review'

const t = ko.access

/**
 * 접속 위치 줄 표(screens "접속 위치") — 임직원 · 자산 상세 구획과 기록 탭이 같은 표를 쓴다. `who` 는 셋째 칸: 임직원 쪽은 자산, 자산 쪽은 사용자,
 * 기록 탭은 출처 · 사람 · 자산 · 근무지를 모두(출처는 분류라 글자만 — 리뷰 R-235 디자인 합의). 미확인은 주황 꼬리표 "미확인" + 줄 끝 "확인"(켜져 있을 때만), 확인한 줄은 결과(이상 있음만 주황).
 * 출발지 IP 는 싣지 않는다 — DB 에만 있다.
 */
export function AccessRows({ rows, who, locale, on, today, me }: {
  rows: AccessRowDto[]
  who: 'asset' | 'person' | 'all'
  locale: string
  on: boolean
  today: string
  me: string
}) {
  return (
    <div className="table-scroll">
      <table className="access-table">
        <thead>
          <tr>
            <th scope="col">{t.colAt}</th>
            {who === 'all' && <th scope="col">{t.colSource}</th>}
            {who === 'all' && <th scope="col">{t.colPerson}</th>}
            <th scope="col">{t.colRegion}</th>
            {who !== 'person' && <th scope="col">{t.colAsset}</th>}
            {who === 'person' && <th scope="col">{t.colUser}</th>}
            {who === 'all' && <th scope="col">{t.colPlace}</th>}
            <th scope="col">{t.colReview}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="num nowrap">{showDate(r.at, { time: true })}</td>
              {who === 'all' && <td className="nowrap">{t.source[r.source]}</td>}
              {who === 'all' && <td><Link href={personHref(locale, r.person.id)}>{r.person.name}</Link></td>}
              <td>{r.region ?? <span className="access-table__unknown">{t.status.UNKNOWN}</span>}</td>
              {who !== 'person' && (
                <td className="mono">{r.asset ? <Link href={assetHref(locale, r.asset.id)}>{r.asset.assetNo}</Link> : '—'}</td>
              )}
              {who === 'person' && <td><Link href={personHref(locale, r.person.id)}>{r.person.name}</Link></td>}
              {who === 'all' && <td>{r.place ?? '—'}</td>}
              <td className="access-table__review">
                {r.status === 'UNCONFIRMED' ? (
                  <>
                    <span className="tag tag--late">{t.status.UNCONFIRMED}</span>
                    {on && <AccessReview id={r.id} at={r.at} today={today} me={me} />}
                  </>
                ) : r.review ? (
                  <span className={r.review.result === 'ISSUE' ? 'access-table__issue' : undefined}>
                    {t.reviewed[r.review.result]} · <span className="num">{showDate(r.review.at)}</span> · {r.review.by}
                  </span>
                ) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * IP 위치 DB 출처 표시 한 줄(12px · 무채색 · 링크). DB-IP Lite 는 CC BY 4.0 이고, 웹 앱은 "위치 DB 결과를 보이거나 쓰는 화면" 에
 * DB-IP.com 링크를 두어야 한다(db-ip.com/db/lite.php). 그래서 기록 탭 · 임직원 · 자산 상세 구획 · 가져오기 화면에 같은 줄을 둔다.
 * 라이선스 의무 표시라 화면 글 줄이기(design-system v3.9)의 예외다.
 */
export function AccessCredit() {
  return <p className="access-credit"><a href="https://db-ip.com" rel="noopener noreferrer">{t.attribution}</a></p>
}
