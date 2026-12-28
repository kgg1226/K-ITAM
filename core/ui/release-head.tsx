import type { ReleaseHeadDto } from '@/core/app/release/read'
import { releaseText as t } from '@/core/locales/ko'
import { showDate } from './date'
import type { IntegrationStatus } from '@/core/domain/integration'
import { ServerTag } from './integrations'
import { IntegrationLine } from './integration-line'

/**
 * 관리자 설정 머리의 버전 줄(screens "관리자 설정", 03-decisions 13-315 ③ · 리뷰 R-267). 12px `--tx3`, 커밋은 title.
 * "업데이트 확인" 줄은 2026-12-29 외부 연동 탭으로 옮겼다(13-383 ① · 리뷰 R-315 — `ReleaseCheckRow`)
 */
export function ReleaseHead({ r }: { r: ReleaseHeadDto }) {
  return (
    <div className="release-head">
      <p className="release-head__version tnum" title={r.commit ? t.commitTitle(r.commit) : undefined}>
        {t.versionLine(r.version, r.installedAt ? showDate(r.installedAt, { time: false }) : null)}
      </p>
    </div>
  )
}

/**
 * 관리자 설정 › 외부 연동 탭의 "업데이트 확인" 줄(13-315 ④ · 13-383 ① · 리뷰 R-267 · R-315). 외부 연동 줄과 같은 꼴 — 새 버전은 주황 태그
 * (공개일 title), 2일 넘은 실패는 주황. 바꾸는 칸은 없다(서버 `.env` — "서버 설정" 태그)
 */
export function ReleaseCheckRow({ r, status }: { r: ReleaseHeadDto; status: IntegrationStatus }) {
  const c = r.check
  const newer = (c.state === 'OK' || c.state === 'FAILING') && c.newer
  return (
    <IntegrationLine
      id="update-check" label={t.rowLabel} status={status}
      words={{ OFF: t.off, NO_HISTORY: t.noRun, failing: t.failing }}
      last={(at, s) => s.state === 'CONNECTED' && c.state === 'OK' ? t.latest(c.latest, at) : t.lastOk(at)} lastClass="tnum form-help"
      tail={newer ? <span className="tag tag--late" title={t.publishedTitle(showDate(newer.publishedAt, { time: false }))}>{t.newer(newer.version)}</span> : null}
      server={<ServerTag />}
    />
  )
}
