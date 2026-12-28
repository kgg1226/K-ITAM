// 관리자 설정 › 외부 연동의 "Microsoft" 줄 하나(screens 관리자 설정 › 외부 연동 · 03-decisions 13-383 ③ · 리뷰 R-316, 결정 보드 Q98 1안 그림).
// Intune(PC 관리) · Microsoft 365(시트 · 임직원 · 등록되지 않은 앱)가 같은 연결 정보 세 값을 쓴다. 머리 줄은 연결 정보와 연결 상태만 —
// "Intune · Microsoft 365" · 회색 "····AB12" · 주황 "권한 일부 없음" · ⋯, 없으면 "연동 안 됨". 그 아래 들여 쓴 갈래가 각자 "마지막 수집 · 실패 n일" 을
// 보인다(공통 갈래 꼴 `IntegrationBranch`). 쓰지 않는 기능의 갈래는 그리지 않는다. 최고 관리자 · 시트 기능이 켜졌을 때만 서버가 줄을 준다.
import type { ReactNode } from 'react'
import type { SeatConnectionDto } from '../dto'
import { ko } from '../locales/ko'
import { seatStatusOf } from '../rules'
import type { IntegrationStatus } from '@/core/domain/integration'
import { showDate } from '@/core/ui/date'
import { IntegrationBranch, IntegrationLine } from '@/core/ui/integration-line'
import { ServerTag } from '@/core/ui/integrations'
import { SeatConnMenu } from './seat-conn-menu'

export function MicrosoftLine({ line, pc, people }: {
  line: SeatConnectionDto
  /** 갈래 "PC 관리" — `ENDPOINT_PROVIDER=intune` 일 때만. 상태는 R-314 한 틀의 endpoint, `.env` 를 쓰는지 · 다른 앱 등록 끝 4자리 */
  pc: { status: IntegrationStatus; env: boolean; separateHint: string | null } | null
  /** 갈래 "임직원" — 임직원 모듈 조각(화면이 받아 넘긴다). 기능이 꺼졌으면 null */
  people: ReactNode
}) {
  const conn = line.connection
  const seat = seatStatusOf(line)
  const branches = (
    <>
      {pc && (
        <IntegrationBranch id="ms-pc" label={ko.msBranch.pc} status={pc.status}
          words={{ NO_HISTORY: ko.seatNoRun, failing: ko.seatFailing }} last={ko.msLast}
          tail={pc.env ? <ServerTag /> : pc.separateHint ? <span className="tag tag--quiet num">{ko.msSeparateTag(`····${pc.separateHint}`)}</span> : null} />
      )}
      {conn && (
        <IntegrationBranch id="ms-seat" label={ko.msBranch.seat} status={seat}
          words={{ NO_HISTORY: ko.seatNoRun, failing: ko.seatFailing }}
          last={(at) => ko.msSeatLast(at, line.lastOk?.assigned ?? 0, line.lastOk?.released ?? 0)} />
      )}
      {conn && people}
      {conn && line.unlisted && (
        <IntegrationBranch id="ms-unlisted" label={ko.msBranch.unlisted} status={line.unlisted}
          words={{ NO_HISTORY: ko.seatNoRun, failing: ko.seatFailing }} last={ko.msLast} />
      )}
    </>
  )
  const hasBranch = !!pc || !!conn
  return (
    <IntegrationLine
      id="seat-microsoft" label={ko.msLabel}
      // 머리 줄은 연결 정보의 상태만 — 수집 결과는 갈래가 보인다
      status={{ key: 'microsoft', state: conn ? 'CONNECTED' : 'NOT_SET', lastOkAt: null, failDays: 0 }}
      words={{ OFF: ko.seatNone, NO_HISTORY: ko.seatNoRun, failing: ko.seatFailing }}
      head={conn ? (
        <>
          <span>{ko.msProducts}</span>
          <span className="tag tag--quiet num" title={ko.seatHintTitle(showDate(conn.savedAt, { time: true }), conn.savedByName)}>{conn.hint}</span>
          {conn.missing.length > 0 && <span className="tag tag--late" title={conn.missing.join(' · ')}>{ko.seatPartial}</span>}
        </>
      ) : null}
      always={(
        <SeatConnMenu provider="MICROSOFT" label={ko.msLabel} saved={conn !== null} canSeal={line.canSeal}
          intune={conn && pc && !pc.env ? { saved: pc.separateHint !== null } : null} />
      )}
      sub={hasBranch ? <div className="integration-branches">{branches}</div> : null}
    />
  )
}
