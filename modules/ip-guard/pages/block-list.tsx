import Link from 'next/link'
import { exactIpv4 } from '@/core/domain/ip/cidr'
import { showDate } from '@/core/ui/date'
import type { BlockDto } from '../dto'
import { ko } from '../locales/ko'
import { BlockActions } from './block-actions'

/**
 * 자동 차단 목록과 해제 · 영구 전환(03-flows 3). **관리자 설정 › 접속 보안 탭에 둔다**(05-questions X-8 (ㄱ), 단계 U-6 —
 * 로그인 이력에서 옮겼다). 살아 있는 차단을 위에 둔다 — 막힌 IP 를 풀어 주는 것이 가장 급한 일이다.
 *
 * 차단 줄마다(살아 있는 차단 · 해제된 차단 모두) **"로그인 이력 보기"** — 로그인 이력 `?ip=<그 IP>` 로 간다(03-decisions 13-163 · 리뷰 R-69).
 * 풀지 영구로 올릴지 정하려면 그 IP 가 어떤 아이디로 몇 번 시도했는지 봐야 한다. 로그인 이력 조회 권한이 없으면(`logBase` 가 null) 그리지 않는다.
 * 링크 이름에 IP 를 잇는다 — 줄마다 같은 글자의 링크가 다른 곳으로 간다(Modern Web Guidance `accessibility`).
 * 로그인 이력은 IPv4 한 주소만 거르므로 그 꼴이 아닌 IP 에는 링크를 두지 않는다 — 걸리지 않아 전체 목록이 나오면 그 IP 의 기록으로 잘못 읽힌다.
 */
export function BlockList({ blocks, release, logBase }: {
  blocks: { active: BlockDto[]; released: BlockDto[] }
  release: boolean
  /** 로그인 이력 화면 주소(`/ko/settings/login-log`). 로그인 이력 조회 권한이 없으면 null */
  logBase: string | null
}) {
  const seeLog = (b: BlockDto) => {
    const ip = logBase ? exactIpv4(b.ip) : null
    if (!ip) return null
    const id = `block-${b.id}`
    return (
      <Link id={`${id}-log`} className="login-log__see" href={`${logBase}?ip=${ip}`} aria-labelledby={`${id}-log ${id}-ip`}>
        {ko.blockSeeLog}
      </Link>
    )
  }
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
                    <span id={`block-${b.id}-ip`}>{b.ip}</span>
                    {b.permanent && <span className="tag tag--warn">{ko.blockPermanent}</span>}
                    {seeLog(b)}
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
                <span className="num" id={`block-${b.id}-ip`}>{b.ip}</span> · {b.reason} · {ko.blockReleasedBy(b.releasedBy, showDate(b.releasedAt, { empty: '' }))}
                {seeLog(b)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
