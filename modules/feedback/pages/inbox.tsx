import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { NotFound } from '@/core/domain/errors'
import { pickMany, type QueryValue } from '@/core/domain/multi-filter'
import { orNotFound } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { StatusFilter } from '@/core/ui/status-filter'
import type { FeedbackDetailDto, FeedbackRowDto } from '../dto'
import { ko } from '../locales/ko'
import { FEEDBACK_CHIPS, canGoPublic, type FeedbackStatus } from '../rules'
import { getFeedback, getFeedbackInbox } from '../service'
import { FeedbackDetail } from './feedback-detail'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 상태 꼬리표의 색 — 접수 노랑 · 검토 중 · Git 작업 등록 파랑 · 완료 초록 · 반려 회색(13-71, 초록은 완료에만) */
export const STATUS_TONE: Record<FeedbackStatus, string> = {
  RECEIVED: 'tag tag--pending', REVIEWING: 'tag tag--info', GIT_REGISTERED: 'tag tag--info', DONE: 'tag tag--ok', REJECTED: 'tag tag--quiet',
}

function GithubCell({ r }: { r: FeedbackRowDto }) {
  if (!canGoPublic(r.kind)) return <span className="tag tag--quiet">{ko.private}</span>
  if (r.issueUrl && r.issueNumber) {
    return <a href={r.issueUrl} target="_blank" rel="noopener noreferrer">#{r.issueNumber}</a>
  }
  if (r.status === 'GIT_REGISTERED') return <span className="tag tag--warn">{ko.noIssue}</span>
  return <span aria-label={ko.issueNone}>—</span>
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.inboxTitle }

/**
 * 의견함(screens "의견함", 03-flows 24, 그림 U8 ②) — **최고 관리자만**(아니면 404). 필터 버튼 · 표 · 고른 의견의 상세.
 * 표의 적은 사람은 직무만, 이름은 상세에만(03-decisions 13-114).
 */
export default async function FeedbackInboxPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ status?: QueryValue; id?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const chips = pickMany(q.status, FEEDBACK_CHIPS)
  const pickedId = typeof q.id === 'string' && UUID.test(q.id) ? q.id : null
  const [inbox, picked] = await Promise.all([
    orNotFound(getFeedbackInbox(ctx, { chips })),
    pickedId
      ? getFeedback(ctx, pickedId).catch((e: unknown): FeedbackDetailDto | null => { if (e instanceof NotFound) return null; throw e })
      : Promise.resolve(null),
  ])
  const base = `/${locale}/feedback`
  const rowHref = (id: string) => {
    const p = new URLSearchParams()
    for (const c of chips) p.append('status', c)
    p.set('id', id)
    return `${base}?${p.toString()}`
  }
  const { counts } = inbox

  return (
    <section className="feedback">
      <PageHead title={ko.inboxTitle} desc={ko.inboxHelp} />
      {/* 필터 버튼 — 공통 조각(13-7). 한 의견은 상태가 하나라 OR 로 잠근다. "완료 확인 필요" 는 R-46b */}
      <StatusFilter
        path={base} param="status" selected={chips} label={ko.inboxFilterLabel} keep={{}}
        items={[
          { value: null, label: ko.inboxAll, count: counts.ALL },
          { value: 'RECEIVED', label: ko.status.RECEIVED, count: counts.RECEIVED },
          { value: 'REVIEWING', label: ko.status.REVIEWING, count: counts.REVIEWING },
          { value: 'GIT_REGISTERED', label: ko.status.GIT_REGISTERED, count: counts.GIT_REGISTERED },
          { value: 'CLOSED', label: ko.chipClosed, count: counts.CLOSED },
        ]}
      />

      {inbox.rows.length === 0 ? (
        <p className="empty fb-empty">{counts.ALL === 0 ? ko.inboxEmpty : ko.inboxEmptyFiltered}</p>
      ) : (
        <div className="fb-table-wrap" role="region" aria-labelledby="fb-table-cap" tabIndex={0}>
          <table className="fb-table">
            <caption id="fb-table-cap" className="sr-only">{ko.inboxTitle}</caption>
            <thead>
              <tr>
                <th scope="col">{ko.colKind}</th>
                <th scope="col">{ko.colTitle}</th>
                <th scope="col">{ko.colWriter}</th>
                <th scope="col">{ko.colStatus}</th>
                <th scope="col">{ko.colGithub}</th>
                <th scope="col">{ko.colDate}</th>
              </tr>
            </thead>
            <tbody>
              {inbox.rows.map((r) => (
                <tr key={r.id} className={r.id === picked?.id ? 'is-picked' : undefined}>
                  <td className={r.kind === 'SECURITY' ? 'fb-table__kind fb-table__kind--security' : 'fb-table__kind'}>{ko.kind[r.kind]}</td>
                  <td className="fb-table__title">
                    <Link href={rowHref(r.id)} scroll={false} aria-current={r.id === picked?.id ? 'true' : undefined}>{r.title}</Link>
                  </td>
                  <td>{r.writerJob ?? ko.noJob}</td>
                  <td><span className={STATUS_TONE[r.status]}>{ko.status[r.status]}</span></td>
                  <td><GithubCell r={r} /></td>
                  <td className="fb-table__date">{showDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {picked && <FeedbackDetail key={picked.id} item={picked} repoState={inbox.repoState} repo={inbox.repo} statusTone={STATUS_TONE} locale={locale} />}
    </section>
  )
}
