// 일반 설정 › 외부 연동의 업무 도구 줄 "Google Workspace" · "Microsoft 365"(screens 외부 연동 · 03-decisions 13-349 ③ ⑥ · 리뷰 R-293).
// 13-278 줄 꼴 그대로 — "마지막 수집 yyyy/mm/dd HH:mm · 할당 n · 해제 m" · "수집 실패 · n일"(2일 넘으면 주황) · "수집 기록 없음" ·
// 연결 정보가 없으면 "연동 안 됨". 연결 정보가 있으면 회색 "····AB12"(저장 시각 · 저장한 사람은 title), 빠진 권한이 있으면 주황
// "권한 일부 없음"(권한 이름은 title). 줄 끝 ⋯ 로 연결 정보 입력 · 변경 · 삭제. 최고 관리자 · 기능이 켜졌을 때만 서버가 줄을 준다.
import type { SeatConnectionDto } from '../dto'
import { ko } from '../locales/ko'
import { integrationWarn } from '@/core/domain/integration'
import { showDate } from '@/core/ui/date'
import { SeatConnMenu } from './seat-conn-menu'

export function SeatSyncLines({ lines }: { lines: SeatConnectionDto[] }) {
  if (lines.length === 0) return null
  return (
    <>
      {lines.map((l) => (
        <div className="settings__row" key={l.provider} id={`seat-${l.provider.toLowerCase()}`}>
          <span className="settings__label">{l.label}</span>
          <div className="integration-row">
            {l.connection === null ? (
              <span className="tag tag--quiet">{ko.seatNone}</span>
            ) : (
              <>
                <span className="tag tag--quiet num" title={ko.seatHintTitle(showDate(l.connection.savedAt, { time: true }), l.connection.savedByName)}>
                  {l.connection.hint}
                </span>
                {l.connection.missing.length > 0 && (
                  <span className="tag tag--late" title={l.connection.missing.join(' · ')}>{ko.seatPartial}</span>
                )}
                {l.failDays > 0 && <span className={integrationWarn(l.failDays) ? 'tag tag--late' : 'tag tag--quiet'}>{ko.seatFailing(l.failDays)}</span>}
                {l.lastOk
                  ? <span className="num form-help">{ko.seatLastSync(showDate(l.lastOk.at, { time: true }), l.lastOk.assigned, l.lastOk.released)}</span>
                  : l.failDays === 0 && <span className="tag tag--quiet">{ko.seatNoRun}</span>}
              </>
            )}
            <SeatConnMenu provider={l.provider} label={l.label} saved={l.connection !== null} canSeal={l.canSeal} />
          </div>
        </div>
      ))}
    </>
  )
}
