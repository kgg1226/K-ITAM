import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { listLoginLogs } from '../service'
import type { LoginResultDto } from '../dto'
import { ko } from '../locales/ko'

const RESULTS: LoginResultDto[] = ['SUCCESS', 'FAIL', 'BLOCKED']

/**
 * 로그인 이력. 로그인 이력 조회 권한으로 연다 — 비용처럼 조회도 제한한다(07-permissions). 탭이 없다.
 * 자동 차단 목록은 **접속 보안** 권한이라 관리자 설정 › 접속 보안 탭으로 옮겼다(05-questions X-8 (ㄱ), 단계 U-6).
 */
export default async function LoginLogPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ result?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const result = RESULTS.find((r) => r === q.result)
  const logs = await orNotFound(listLoginLogs(ctx, { result }))
  const base = `/${locale}/settings/login-log`

  return (
    <section className="login-log">
      <PageHead title={ko.logTitle} count={logs.length} desc={ko.logHelp} />
      <nav className="login-log__filter" aria-label={ko.logFilterLabel}>
        <Link href={base} aria-current={!result ? 'page' : undefined}>{ko.filterAll}</Link>
        {RESULTS.map((r) => (
          <Link key={r} href={`${base}?result=${r}`} aria-current={result === r ? 'page' : undefined}>
            {ko.logResult[r]}
          </Link>
        ))}
      </nav>
      {logs.length === 0 ? (
        <p className="empty">{ko.logEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="login-log__table">
            <thead>
              <tr>
                <th>{ko.logColAt}</th>
                <th>{ko.logColAccount}</th>
                <th>{ko.logColIp}</th>
                <th>{ko.logColResult}</th>
                <th>{ko.logColDevice}</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((r) => (
                <tr key={r.id}>
                  <td className="num">{showDate(r.at)}</td>
                  <td>{r.account ?? '—'}</td>
                  <td className="num">{r.ip}</td>
                  <td>
                    <span className={`login-log__result login-log__result--${r.result.toLowerCase()}`}>
                      {ko.logResult[r.result]}
                    </span>
                    {r.failReason && <span className="form-help"> {ko.logReason[r.failReason] ?? r.failReason}</span>}
                  </td>
                  <td>
                    {r.device ?? '—'}
                    {r.newDevice && <span className="tag">{ko.logNewDevice}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
