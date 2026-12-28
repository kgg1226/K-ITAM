// 관리자 설정 › 외부 연동 탭의 넷째 · 다섯째 줄 "보안 교육 이수" · "보안 서약"(03-flows 34 · 03-decisions 13-290 · 리뷰 R-244).
// 13-278 줄 꼴 그대로 — 제품 · 마지막 수집 · "수집 실패 · n일"(2일 넘으면 주황) · "수집 기록 없음" · "연동 안 됨".
// 최고 관리자 · 기능이 켜졌을 때만 서버가 값을 준다(아니면 null 이라 아무것도 그리지 않는다).
import type { TrainingSyncLineDto } from '../dto'
import { ko } from '../locales/ko'
import { showDate } from '@/core/ui/date'
import { ServerTag } from '@/core/ui/integrations'
import { SyncUnknownButton } from './sync-unknown'

export function TrainingSyncLines({ lines }: { lines: TrainingSyncLineDto[] | null }) {
  if (!lines) return null
  return (
    <>
      {lines.map((l) => (
        <div className="settings__row settings__row--top" key={l.kind} id={`sync-${l.kind.toLowerCase()}`}>
          <span className="settings__label">{ko.syncLabel[l.kind]}</span>
          <div className="integration-stack">
            <div className="integration-row">
              {l.state === 'NONE' ? (
                <span className="tag tag--quiet">{ko.syncNone}</span>
              ) : (
                <>
                  <span>{ko.syncProvider[l.provider] ?? l.provider}</span>
                  {l.state === 'NO_RUN' && <span className="tag tag--quiet">{ko.syncNoRun}</span>}
                  {l.state === 'OK' && l.lastOkAt && <span className="num form-help">{ko.syncLast(showDate(l.lastOkAt, { time: true }))}</span>}
                  {l.state === 'FAILING' && (
                    <>
                      <span className={l.warn ? 'tag tag--late' : 'tag tag--quiet'}>{ko.syncFailing(l.days)}</span>
                      {l.lastOkAt && <span className="num form-help">{ko.syncLast(showDate(l.lastOkAt, { time: true }))}</span>}
                    </>
                  )}
                </>
              )}
              <ServerTag />
            </div>
            {(l.state === 'OK' || l.state === 'FAILING') && l.unknown.length > 0 && (
              <p className="integration-sub">
                <SyncUnknownButton title={ko.syncUnknownTitle(ko.syncLabel[l.kind])} rows={l.unknown} />
              </p>
            )}
          </div>
        </div>
      ))}
    </>
  )
}
