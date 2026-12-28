// 관리자 설정 › 외부 연동 업무 도구 줄 아래 "임직원 수집" 한 줄(screens 외부 연동, 03-flows 14-3 · 리뷰 R-300).
// 회색 작은 글자 "임직원 수집 · 마지막 yyyy/mm/dd HH:mm · 등록 n" · 실패면 "임직원 수집 · 실패 n일"(2일 넘으면 주황) ·
// 대상 아님이 있으면 회색 작은 글자 버튼 "대상 아님 n개". 최고 관리자 · 기능이 켜졌을 때만 서버가 값을 준다(아니면 null).
import type { PeopleSyncLineDto } from '../dto'
import { ko } from '../locales/ko'
import { integrationTag, type IntegrationStatus } from '@/core/domain/integration'
import { IntegrationBranch } from '@/core/ui/integration-line'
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

/** 줄 값 → 한 틀 상태 — 공급자 하나로 좁힌 줄(리뷰 R-316)은 `integrationsOf` 의 people(공급자 합침)과 값이 달라 여기서 만든다 */
export function peopleStatusOf(line: PeopleSyncLineDto): IntegrationStatus {
  const key = 'people'
  if (line.state === 'OK') return { key, state: 'CONNECTED', lastOkAt: line.lastOkAt, failDays: 0 }
  if (line.state === 'NO_RUN') return { key, state: 'NO_HISTORY', lastOkAt: null, failDays: 0 }
  return { key, state: 'FAILING', lastOkAt: null, failDays: line.days }
}

/**
 * "Microsoft" 줄 아래 갈래 "임직원"(screens 외부 연동 · 13-383 ③ · 리뷰 R-316) — "임직원 · 마지막 수집 yyyy/mm/dd HH:mm · 등록 n" ·
 * 실패 "임직원 · 수집 실패 · n일"(2일 넘으면 주황) · 대상 아님이 있으면 끝에 "대상 아님 n개" 버튼. 값은 Microsoft 실행 기록만(서버가 좁힘)
 */
export function PeopleSyncBranch({ line }: { line: PeopleSyncLineDto | null }) {
  if (!line) return null
  const created = line.state === 'OK' ? line.created : 0
  return (
    <IntegrationBranch id="people-sync" label={t.branch} status={peopleStatusOf(line)}
      words={{ NO_HISTORY: t.branchNoRun, failing: t.branchFailing }} last={(at) => t.branchLast(at, created)}
      tail={line.excluded.length > 0 ? <PeopleSyncExcludedButton rows={line.excluded} /> : null} />
  )
}
