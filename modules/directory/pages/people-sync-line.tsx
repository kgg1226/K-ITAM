// 일반 설정 › 외부 연동 업무 도구 줄 아래 "임직원 수집" 한 줄(screens 외부 연동, 03-flows 14-3 · 리뷰 R-300).
// 회색 작은 글자 "임직원 수집 · 마지막 yyyy/mm/dd HH:mm · 등록 n" · 실패면 "임직원 수집 · 실패 n일"(2일 넘으면 주황) ·
// 대상 아님이 있으면 회색 작은 글자 버튼 "대상 아님 n개". 최고 관리자 · 기능이 켜졌을 때만 서버가 값을 준다(아니면 null).
import type { PeopleSyncLineDto } from '../dto'
import { ko } from '../locales/ko'
import { integrationTag, type IntegrationStatus } from '@/core/domain/integration'
import { showDate } from '@/core/ui/date'
import { PeopleSyncExcludedButton } from './people-sync-excluded'

const t = ko.peopleSync

/** `status` 는 R-314 한 틀 값(`integrationsOf(ctx)` 의 people) — 주황 판정은 그 값으로(리뷰 450). 이 줄은 업무 도구 줄 아래 갈래라 R-316 에서 Microsoft 줄로 들어간다 */
export function PeopleSyncLine({ line, status }: { line: PeopleSyncLineDto | null; status: IntegrationStatus | null }) {
  if (!line || !status) return null
  const warn = integrationTag(status)?.warn ?? false
  return (
    <div className="settings__row" id="people-sync">
      <span className="settings__label" aria-hidden />
      <p className="integration-sub">
        {line.state === 'OK' && <span className="num">{t.line(showDate(line.lastOkAt, { time: true }), line.created)}</span>}
        {line.state === 'NO_RUN' && <span>{t.lineNoRun}</span>}
        {line.state === 'FAILING' && <span className={warn ? 'tag tag--late' : undefined}>{t.lineFailing(line.days)}</span>}
        {line.excluded.length > 0 && <> · <PeopleSyncExcludedButton rows={line.excluded} /></>}
      </p>
    </div>
  )
}
