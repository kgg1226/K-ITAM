import { showDate } from '@/core/ui/date'
import type { BlockDto } from '../dto'
import { ko } from '../locales/ko'
import { BlockActions } from './block-actions'

/**
 * 자동 차단 목록과 해제 · 영구 전환(03-flows 3). **관리자 설정 › 접속 보안 탭에 둔다**(05-questions X-8 (ㄱ), 단계 U-6 —
 * 로그인 이력에서 옮겼다). 살아 있는 차단을 위에 둔다 — 막힌 IP 를 풀어 주는 것이 가장 급한 일이다.
 */
export function BlockList({ blocks, release }: { blocks: { active: BlockDto[]; released: BlockDto[] }; release: boolean }) {
  return (
    <section className="ip-guard__blocks" id="blocks" aria-label={ko.blockTitle}>
      <header className="login-log__head">
        <h2>{ko.blockTitle}</h2>
        <p>{ko.blockHelp}</p>
      </header>
      {blocks.active.length === 0 ? (
        <p className="empty">{ko.blockEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="login-log__blocks">
            <thead>
              <tr>
                <th>{ko.blockColIp}</th>
                <th>{ko.blockColReason}</th>
                <th>{ko.blockColTarget}</th>
                <th>{ko.blockColAt}</th>
                {release && <th className="login-log__act">{ko.actions}</th>}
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
                  <td className="num">{showDate(b.blockedAt)}</td>
                  {release && (
                    <td className="login-log__act">
                      <BlockActions id={b.id} version={b.version} permanent={b.permanent} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="form-help">{ko.blockNat}</p>

      {blocks.released.length > 0 && (
        <details className="login-log__released">
          <summary>{ko.blockReleasedTitle} <span className="count">{blocks.released.length}</span></summary>
          <ul>
            {blocks.released.map((b) => (
              <li key={b.id}>
                <span className="num">{b.ip}</span> · {b.reason} · {ko.blockReleasedBy(b.releasedBy, showDate(b.releasedAt, { empty: '' }))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
