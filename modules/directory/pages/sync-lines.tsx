// 관리자 설정 › 외부 연동 탭의 넷째 · 다섯째 줄 "보안 교육 이수" · "보안 서약"(03-flows 34 · 03-decisions 13-290 · 리뷰 R-244).
// 13-278 줄 꼴 그대로(공통 줄 IntegrationLine) — 제품 · 마지막 수집 · "수집 실패 · n일"(2일 넘으면 주황) · "수집 기록 없음" · "연동 안 됨".
// 최고 관리자 · 기능이 켜졌을 때만 서버가 값을 준다(아니면 null 이라 아무것도 그리지 않는다).
import type { IntegrationStatus } from '@/core/domain/integration'
import type { TrainingSyncLineDto } from '../dto'
import { ko } from '../locales/ko'
import { ServerTag } from '@/core/ui/integrations'
import { IntegrationLine } from '@/core/ui/integration-line'
import { SyncUnknownButton } from './sync-unknown'

/** `status` 는 R-314 한 틀 값(`integrationsOf(ctx)` 의 training · pledge) — 태그 · 마지막 수집은 이 값으로(리뷰 450). 값이 없는 줄은 그리지 않는다 */
export function TrainingSyncLines({ lines, status }: { lines: TrainingSyncLineDto[] | null; status: Partial<Record<'TRAINING' | 'PLEDGE', IntegrationStatus>> }) {
  if (!lines) return null
  return (
    <>
      {lines.map((l) => {
        const s = status[l.kind]
        if (!s) return null
        return (
          <IntegrationLine
            key={l.kind} id={`sync-${l.kind.toLowerCase()}`} top
            label={ko.syncLabel[l.kind]} status={s}
            words={{ OFF: ko.syncNone, NO_HISTORY: ko.syncNoRun, failing: ko.syncFailing }}
            head={l.state === 'NONE' ? null : <span>{ko.syncProvider[l.provider] ?? l.provider}</span>}
            last={(at) => ko.syncLast(at)}
            server={<ServerTag />}
            sub={(l.state === 'OK' || l.state === 'FAILING') && l.unknown.length > 0 ? (
              <p className="integration-sub">
                <SyncUnknownButton title={ko.syncUnknownTitle(ko.syncLabel[l.kind])} rows={l.unknown} />
              </p>
            ) : null}
          />
        )
      })}
    </>
  )
}
