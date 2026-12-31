import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { showDate } from '@/core/ui/date'
import { assetListHref, cloudCheckHref } from '@/core/ui/links'
import { canSeeCloudCheck, cloudResult } from '@/core/app/cloud/read'
import { cloudText as t } from '@/core/locales/ko'
import { listCloudClasses } from '../service'
import { CloudAddedTable } from './cloud-added'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.title }

/**
 * 클라우드 목록 대조 결과(03-decisions 13-280 ④ · 03-flows 31 · 리뷰 R-233, 시안 cloud-assets-1217 1안) — 자산 ⋯ "클라우드 목록 대조".
 * 상단 한 줄 "yyyy/mm/dd HH:mm 자동 대조" + 건수(새로 생김 · 연결 후보(있을 때, 13-313 ③) · 목록에 없음 · 그대로 · 오류), "목록에 없음" 은 1 이상이면 주황 · 누르면 자산 목록
 * `?cloud=missing`, 오류는 1 이상이면 붉은색(가져오기 결과 줄과 같은 꼴, 13-239). 아래 "새로 생김" 표 위 "일괄 등록".
 * 연동하지 않은 설치처 · 자산을 등록할 수 없는 사람은 404 — 메뉴도 없다.
 */
export default async function CloudCheckPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  // 연결 후보 줄만(03-flows 31 "건수 줄" · 리뷰 R-265) — 건수 줄의 "연결 후보 n" 을 누르면
  const onlyLink = (await props.searchParams).link === '1'
  if (!canSeeCloudCheck(ctx)) notFound()
  const [r, classes] = await Promise.all([cloudResult(), listCloudClasses(ctx)])
  if (!r) notFound()
  const last = r.last
  const missingHref = assetListHref(locale, { cloud: 'missing' })

  return (
    <section className="assets cloud-check">
      <Tabs items={tabsOf(ctx, '/assets')} current="/assets" locale={locale} />
      <PageHead title={t.title} />

      <p className="import__counts num cloud-check__counts">
        <span className="import__when">{last ? t.auto(showDate(last.at, { time: true })) : t.noRun}</span>
        {r.failed && <span className="tag tag--late">{t.failed(showDate(r.failed.at, { time: true }))}</span>}
        {last && (
          <>
            {/* 새로 생김은 연결 후보를 뺀 수(13-313 ③). 연결 후보는 1 이상일 때만, 숫자만 주황 · 누르면 표가 후보 줄만 */}
            <span>{onlyLink ? <Link href={cloudCheckHref(locale)}>{t.added} {r.added.length - r.linkCount}</Link> : <>{t.added} {r.added.length - r.linkCount}</>}</span>
            {r.linkCount > 0 && (
              <span>
                {onlyLink
                  ? <>{t.linkCount} <span className="is-warn">{r.linkCount}</span></>
                  : <Link href={cloudCheckHref(locale, { link: '1' })}>{t.linkCount} <span className="is-warn">{r.linkCount}</span></Link>}
              </span>
            )}
            <span>
              {last.missing > 0 ? <Link className="is-warn" href={missingHref}>{t.missing} {last.missing}</Link> : <>{t.missing} 0</>}
            </span>
            <span>{t.same} {last.same}</span>
            <span className={last.errors > 0 ? 'is-error' : undefined}>{t.errors} {last.errors}</span>
          </>
        )}
      </p>

      {last && (
        <CloudAddedTable rows={onlyLink ? r.added.filter((a) => a.link?.kind === 'one') : r.added} classes={classes} locale={locale} onlyLink={onlyLink} />
      )}
    </section>
  )
}
