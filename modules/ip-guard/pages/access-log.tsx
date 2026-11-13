import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { listAccessLogs, listBlocks } from '../service'
import type { LoginResultDto } from '../dto'
import { ko } from '../locales/ko'
import { BlockActions } from './block-actions'

const RESULTS: LoginResultDto[] = ['SUCCESS', 'FAIL', 'BLOCKED']

/**
 * 로그인 이력과 자동 차단. 시스템 운영자만 연다 — 비용처럼 조회도 제한한다(07-permissions).
 * 살아 있는 차단을 위에 둔다. 막힌 IP 를 풀어 주는 것이 이 화면에서 가장 급한 일이다.
 */
export default async function AccessLogPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ result?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const result = RESULTS.find((r) => r === q.result)
  const [logs, blocks] = await orNotFound(Promise.all([listAccessLogs(ctx, { result }), listBlocks(ctx)]))
  const base = `/${locale}/settings/access-log`

  return (
    <section className="access-log">
      <Tabs items={tabsOf(ctx, '/settings/access-log')} current="/settings/access-log" locale={locale} />

      <header className="access-log__head">
        <h1>{ko.blockTitle}</h1>
        <p>{ko.blockHelp}</p>
      </header>
      {blocks.active.length === 0 ? (
        <p className="empty">{ko.blockEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="access-log__blocks">
            <thead>
              <tr>
                <th>{ko.blockColIp}</th>
                <th>{ko.blockColReason}</th>
                <th>{ko.blockColTarget}</th>
                <th>{ko.blockColAt}</th>
                <th className="access-log__act">{ko.actions}</th>
              </tr>
            </thead>
            <tbody>
              {blocks.active.map((b) => (
                <tr key={b.id}>
                  <td className="num">
                    {b.ip}
                    {b.permanent && <span className="tag tag--warn">{ko.blockPermanent}</span>}
                  </td>
                  <td>{b.reason}</td>
                  <td>{b.target ?? '—'}</td>
                  <td className="num">{b.blockedAt}</td>
                  <td className="access-log__act">
                    <BlockActions id={b.id} version={b.version} permanent={b.permanent} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="form-help">{ko.blockNat}</p>

      {blocks.released.length > 0 && (
        <details className="access-log__released">
          <summary>{ko.blockReleasedTitle} <span className="count">{blocks.released.length}</span></summary>
          <ul>
            {blocks.released.map((b) => (
              <li key={b.id}>
                <span className="num">{b.ip}</span> · {b.reason} · {ko.blockReleasedBy(b.releasedBy, b.releasedAt ?? '')}
              </li>
            ))}
          </ul>
        </details>
      )}

      <header className="access-log__head">
        <h1>{ko.logTitle} <span className="count">{logs.length}</span></h1>
        <p>{ko.logHelp}</p>
      </header>
      <nav className="access-log__filter" aria-label={ko.logFilterLabel}>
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
          <table className="access-log__table">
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
                  <td className="num">{r.at}</td>
                  <td>{r.account ?? '—'}</td>
                  <td className="num">{r.ip}</td>
                  <td>
                    <span className={`access-log__result access-log__result--${r.result.toLowerCase()}`}>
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
