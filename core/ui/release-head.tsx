import type { ReleaseHeadDto } from '@/core/app/release/read'
import { releaseText as t } from '@/core/locales/ko'
import { showDate } from './date'
import { ServerTag } from './integrations'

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
export function ReleaseCheckRow({ r }: { r: ReleaseHeadDto }) {
  const c = r.check
  const newer = (c.state === 'OK' || c.state === 'FAILING') && c.newer
  return (
    <div className="settings__row" id="update-check">
      <span className="settings__label">{t.rowLabel}</span>
      <div className="integration-row">
        {c.state === 'OFF' && <span className="tag tag--quiet">{t.off}</span>}
        {c.state === 'NO_RUN' && <span className="tag tag--quiet">{t.noRun}</span>}
        {c.state === 'OK' && <span className="tnum form-help">{t.latest(c.latest, showDate(c.checkedAt, { time: true }))}</span>}
        {c.state === 'FAILING' && (
          <>
            <span className={c.warn ? 'tag tag--late' : 'tag tag--quiet'}>{t.failing(c.days)}</span>
            {c.lastOkAt && <span className="tnum form-help">{t.lastOk(showDate(c.lastOkAt, { time: true }))}</span>}
          </>
        )}
        {newer && <span className="tag tag--late" title={t.publishedTitle(showDate(newer.publishedAt, { time: false }))}>{t.newer(newer.version)}</span>}
        <ServerTag />
      </div>
    </div>
  )
}
