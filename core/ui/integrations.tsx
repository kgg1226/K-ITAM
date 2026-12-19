import type { EndpointIntegrationDto } from '@/core/app/endpoint/read'
import { endpointText as t } from '@/core/locales/ko'
import { showDate } from './date'

/**
 * 일반 설정 › 외부 연동(03-decisions 13-278 ④ · 리뷰 R-231) — 최고 관리자만. 줄 하나 "PC 관리 프로그램 · 제품 · 마지막 수집 시각".
 * Slack 연결 줄과 같은 꼴(상태 태그 + 시각). 실패는 "수집 실패 · n일" 회색 → 2일 넘으면 주황, 연동 없음은 "연동 안 됨" 회색.
 * 설정은 서버 `.env` 라 화면에서 바꾸는 칸이 없다. R-233(클라우드 대조)이 같은 꼴의 줄을 더한다.
 */
export function Integrations({ endpoint }: { endpoint: EndpointIntegrationDto }) {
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
    </div>
  )
}
