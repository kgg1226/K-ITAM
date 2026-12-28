import type { ReactNode } from 'react'
import type { EndpointIntegrationDto } from '@/core/app/endpoint/read'
import type { CloudIntegrationDto } from '@/core/app/cloud/read'
import { CLOUD_ACTIONS, type CloudCredentialView } from '@/core/app/cloud/credential'
import type { CloudBillLineDto } from '@/core/app/cloud/bill'
import { cloudText as c, endpointText as t } from '@/core/locales/ko'
import { showDate } from './date'
import { CloudKeyMenu } from './cloud-key'

/** 서버 `.env` 로 켜는 연결의 회색 태그(13-383 ②) — 화면에서 바꾸는 칸이 없다는 표시. 바꾸는 곳은 title */
export function ServerTag() {
  return <span className="tag tag--quiet" title={t.serverTagTitle}>{t.serverTag}</span>
}

/**
 * 이름 줄만 두는 연결(13-383 ② — 환율 · 접속 위치 IP 목록 · 의견함 저장소). 상태는 각 화면 안에서 보므로 이름 · "서버 설정" 태그 ·
 * 끝의 회색 링크만. 화면이 꺼진 기능의 줄은 부르는 쪽이 뺀다(`shown`)
 */
export function NameOnlyLines({ locale, shown }: { locale: string; shown: readonly string[] }) {
  return (
    <>
      {t.nameOnly.filter((x) => shown.includes(x.href)).map((x) => (
        <div className="settings__row" key={x.href}>
          <span className="settings__label">{x.label}</span>
          <div className="integration-row">
            <ServerTag />
            <a className="integration-link" href={`/${locale}${x.href}`}>{x.link} →</a>
          </div>
        </div>
      ))}
    </>
  )
}


const deniedOf = (cred: CloudCredentialView | null, action: string): string | null =>
  cred?.mode === 'KEY' && cred.missing.includes(action) ? action : null

/** 작은 글자 한 갈래 "자원 대조 · yyyy/mm/dd HH:mm" — 실패 · 권한 없음만 주황(권한 이름은 title) */
function SubPart({ label, at, failed, denied }: { label: string; at: string | null; failed: boolean; denied: string | null }) {
  const warn = failed || !!denied
  const tail = denied ? c.subDenied : failed ? c.subFailed : at ? showDate(at, { time: true }) : c.subNone
  return (
    <span className={warn ? 'integration-sub__part is-warn' : 'integration-sub__part'}
      title={denied ? c.deniedTitle(denied) : failed && at ? c.lastSynced(showDate(at, { time: true })) : undefined}>
      {label} · {tail}
    </span>
  )
}

/**
 * 관리자 설정 › 외부 연동 탭(03-decisions 13-278 ④ · 13-383 · 리뷰 R-231 · R-315, 예전 자리는 일반 설정 카드) — 최고 관리자만. 줄 하나 "PC 관리 프로그램 · 제품 · 마지막 수집 시각".
 * Slack 연결 줄과 같은 꼴(상태 태그 + 시각). 실패는 "수집 실패 · n일" 회색 → 2일 넘으면 주황, 연동 없음은 "연동 안 됨" 회색.
 * 셋째 줄 "원격 접속 기록 · 가져오기로 넣음 · 마지막 yyyy/mm/dd"(리뷰 R-235)는 접속 위치를 켰을 때만, 기록이 없으면 "가져온 기록 없음" 무채색.
 * 설정은 서버 `.env` 라 화면에서 바꾸는 칸이 없다. 둘째 줄 "클라우드 · AWS · 마지막 대조 시각"(13-280 ④ · 리뷰 R-233)은 같은 꼴 — 실패 "대조 실패 · n일".
 */
export function Integrations({ endpoint, cloud, credential = null, bill = null, backupDenied = false, exposureDenied = false, unlinked = 0, remote, extra = null }: {
  endpoint: EndpointIntegrationDto
  cloud: CloudIntegrationDto
  /** "AWS 읽기 연결" 자격 표시(13-342 · 리뷰 R-288) — 인스턴스 역할 · 접근 키 ····AB12(저장한 사람 이름은 화면이 바꿔 넣음) · 키 없음 */
  credential?: CloudCredentialView | null
  /** 청구액 수집 갈래 — 연동하지 않았으면 null */
  bill?: CloudBillLineDto
  /** 백업 시각 수집의 마지막 실행이 권한 없음 — 그때만 셋째 갈래 "백업 조회 · 권한 없음"(리뷰 R-291) */
  backupDenied?: boolean
  /** 외부 공개 판정의 마지막 실행이 권한 없음 — 그때만 갈래 "공개 판정 · 권한 없음"(리뷰 R-271) */
  exposureDenied?: boolean
  /** 연결할 계약이 없는 계정 수(0 이면 줄 없음) */
  unlinked?: number
  /** 셋째 줄 "원격 접속 기록"(리뷰 R-235) — 접속 위치를 켰을 때만. 가져오기로만 넣으므로 마지막으로 넣은 날 */
  remote: { lastImportedAt: string | null } | null
  /** 카드 끝에 끼울 모듈의 줄 — 보안 교육 이수 · 서약 자동 수집(리뷰 R-244). 모듈 조각이라 화면(설정 페이지)이 받아 넘긴다 */
  extra?: ReactNode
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
          <ServerTag />
        </div>
      </div>
      <div className="settings__row">
        <span className="settings__label">{c.rowLabel}</span>
        <div className="integration-stack">
          <div className="integration-row">
            {cloud.state === 'NONE' ? (
              <span className="tag tag--quiet">{t.none}</span>
            ) : (
              <>
                <span>{c.provider[cloud.provider] ?? cloud.provider}</span>
                {cloud.state === 'NO_RUN' && <span className="tag tag--quiet">{c.noSync}</span>}
                {cloud.state === 'FAILING' && (
                  <span className={cloud.warn ? 'tag tag--late' : 'tag tag--quiet'}>{c.failing(cloud.days)}</span>
                )}
                {credential?.mode === 'INSTANCE_ROLE' && <span className="tag tag--quiet">{c.instanceRole}</span>}
                {credential?.mode === 'KEY' && (
                  <span className="tag tag--quiet num" title={c.keyTitle(showDate(credential.savedAt, { time: true }), credential.savedByName)}>
                    {c.keyTag(credential.key)}
                  </span>
                )}
                {(credential?.mode === 'KEY' || credential?.mode === 'NO_KEY') && (
                  <CloudKeyMenu saved={credential.mode === 'KEY'} canSeal={credential.mode === 'KEY' || credential.canSeal} />
                )}
              </>
            )}
            <ServerTag />
          </div>
          {cloud.state !== 'NONE' && (
            <p className="integration-sub num">
              <SubPart label={c.subResources} at={cloud.state === 'NO_RUN' ? null : cloud.lastOkAt}
                failed={cloud.state === 'FAILING'} denied={deniedOf(credential, CLOUD_ACTIONS.resources)} />
              {bill && (
                <SubPart label={c.subBill} at={bill.lastOkAt} failed={bill.failing}
                  denied={deniedOf(credential, CLOUD_ACTIONS.bill) ?? (bill.reason === 'AUTH' ? CLOUD_ACTIONS.bill : null)} />
              )}
              {backupDenied && <SubPart label={c.subBackup} at={null} failed={false} denied={CLOUD_ACTIONS.backup} />}
              {exposureDenied && <SubPart label={c.subExposure} at={null} failed={false} denied={CLOUD_ACTIONS.exposure} />}
            </p>
          )}
          {unlinked > 0 && <p className="integration-sub">{c.unlinked(unlinked)}</p>}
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
      {extra}
    </div>
  )
}
