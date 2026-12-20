import type { EndpointIntegrationDto } from '@/core/app/endpoint/read'
import type { CloudIntegrationDto } from '@/core/app/cloud/read'
import { cloudText as c, endpointText as t } from '@/core/locales/ko'
import { showDate } from './date'

/**
 * 일반 설정 › 외부 연동(03-decisions 13-278 ④ · 리뷰 R-231) — 최고 관리자만. 줄 하나 "PC 관리 프로그램 · 제품 · 마지막 수집 시각".
 * Slack 연결 줄과 같은 꼴(상태 태그 + 시각). 실패는 "수집 실패 · n일" 회색 → 2일 넘으면 주황, 연동 없음은 "연동 안 됨" 회색.
 * 셋째 줄 "원격 접속 기록 · 가져오기로 넣음 · 마지막 yyyy/mm/dd"(리뷰 R-235)는 접속 위치를 켰을 때만, 기록이 없으면 "가져온 기록 없음" 무채색.
 * 설정은 서버 `.env` 라 화면에서 바꾸는 칸이 없다. 둘째 줄 "클라우드 · AWS · 마지막 대조 시각"(13-280 ④ · 리뷰 R-233)은 같은 꼴 — 실패 "대조 실패 · n일".
 */
export function Integrations({ endpoint, cloud, remote }: {
  endpoint: EndpointIntegrationDto
  cloud: CloudIntegrationDto
  /** 셋째 줄 "원격 접속 기록"(리뷰 R-235) — 접속 위치를 켰을 때만. 가져오기로만 넣으므로 마지막으로 넣은 날 */
  remote: { lastImportedAt: string | null } | null
}) {
  return (
    <div className="settings__card" id="integrations">
      <h2 className="settings__sub">
        {t.integrationTitle} <span className="settings__scope">{t.integrationScope}</span>
      </h2>
      <div className="settings__row">
        <span className="settings__label">{t.rowLabel}</span>
        <div className="integration-row">
          {endpoint.state === 'NONE' ? (
            <span className="tag tag--quiet">{t.none}</span>
          ) : (
            <>
              <span>{t.provider[endpoint.provider] ?? endpoint.provider}</span>
              {endpoint.state === 'NO_RUN' && <span className="tag tag--quiet">{t.noRun}</span>}
              {endpoint.state === 'OK' && <span className="num form-help">{t.lastCollected(showDate(endpoint.lastOkAt, { time: true }))}</span>}
              {endpoint.state === 'FAILING' && (
                <>
                  <span className={endpoint.warn ? 'tag tag--late' : 'tag tag--quiet'}>{t.failing(endpoint.days)}</span>
                  {endpoint.lastOkAt && <span className="num form-help">{t.lastCollected(showDate(endpoint.lastOkAt, { time: true }))}</span>}
                </>
              )}
            </>
          )}
        </div>
      </div>
      <div className="settings__row">
        <span className="settings__label">{c.rowLabel}</span>
        <div className="integration-row">
          {cloud.state === 'NONE' ? (
            <span className="tag tag--quiet">{t.none}</span>
          ) : (
            <>
              <span>{c.provider[cloud.provider] ?? cloud.provider}</span>
              {cloud.state === 'NO_RUN' && <span className="tag tag--quiet">{c.noSync}</span>}
              {cloud.state === 'OK' && <span className="num form-help">{c.lastSynced(showDate(cloud.lastOkAt, { time: true }))}</span>}
              {cloud.state === 'FAILING' && (
                <>
                  <span className={cloud.warn ? 'tag tag--late' : 'tag tag--quiet'}>{c.failing(cloud.days)}</span>
                  {cloud.lastOkAt && <span className="num form-help">{c.lastSynced(showDate(cloud.lastOkAt, { time: true }))}</span>}
                </>
              )}
            </>
          )}
        </div>
      </div>
      {remote && (
        <div className="settings__row">
          <span className="settings__label">{t.remoteLabel}</span>
          <div className="integration-row">
            {remote.lastImportedAt
              ? <span className="num form-help">{t.remoteImported(showDate(remote.lastImportedAt))}</span>
              : <span className="tag tag--quiet">{t.remoteNone}</span>}
          </div>
        </div>
      )}
    </div>
  )
}
