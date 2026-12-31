// 관리자 설정 › 외부 연동(screens "관리자 설정", 03-decisions 13-383 ① ② · 리뷰 R-315). 최고 관리자만 — 다른 사람에게는 탭이 없고 주소는 404.
// 연결 상태를 보던 세 곳(일반 설정 "외부 연동" 카드 · 관리자 설정 머리 "업데이트 확인" 줄 · 알림 · 메신저 탭 "메신저 연결")을 이 탭 하나로 모은다.
// Microsoft 는 줄 하나에 갈래 넷(13-383 ③ · 리뷰 R-316) — 시트 기능이 켜졌으면 Intune 줄 · 임직원 한 줄이 그 갈래로 들어간다.
// 줄의 모양은 예전 자리의 규칙 그대로이고, 줄은 공통 꼴 `IntegrationLine` · 상태는 `integrationsOf(ctx)` 값이다(리뷰 450). 연결 정보 입력 · 변경 · 삭제의 권한 확인과 변경 이력은 각 api · service 가 그대로 본다.
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canAssignNotification, isSuperadmin } from '@/core/domain/auth/policy'
import { featureOfPath, isFeatureOn } from '@/core/domain/features'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { integrationsOf } from '@/core/slots'
import { endpointIntegration } from '@/core/app/endpoint/read'
import { intuneSetup } from '@/core/app/endpoint'
import { cloudIntegration } from '@/core/app/cloud/read'
import { cloudCredentialView } from '@/core/app/cloud/credential'
import { cloudBillLine } from '@/core/app/cloud/bill'
import { cloudBackupDenied } from '@/core/app/cloud/backup'
import { cloudExposureDenied } from '@/core/app/cloud/exposure'
import { getMessengerStatus } from '@/core/app/notify/settings'
import { endpointText } from '@/core/locales/ko'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { Integrations, NameOnlyLines } from '@/core/ui/integrations'
import { ReleaseCheckRow } from '@/core/ui/release-head'
import { MessengerBox } from '@/core/ui/messenger-box'
import { countUnlinkedCloudAccounts } from '@/modules/cost/reads'
import { findRemoteAccessIntegration } from '@/modules/ip-guard/reads'
import { getPeopleSyncLine, getTrainingSyncLines } from '@/modules/directory/reads'
import { PeopleSyncBranch, PeopleSyncLine, TrainingSyncLines, peopleStatusOf } from '@/modules/directory/ui'
import { listSeatConnections } from '@/modules/account/reads'
import { MicrosoftLine, SeatSyncLines } from '@/modules/account/ui'
import { settingsText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: settingsText.adminTitle }

export default async function IntegrationSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!isSuperadmin(ctx)) notFound()
  const { locale } = await props.params
  const [head, endpoint, cloud, remote, credential, bill, unlinked, sync, seatLines, backupDenied, exposureDenied, peopleLine, messenger, lines, intune, peopleMs, peopleGoogle] = await Promise.all([
    adminSettingsHead(ctx),
    endpointIntegration(),
    cloudIntegration(),
    // 원격 접속 기록(13-281 · 리뷰 R-235) — 접속 위치를 켰을 때만
    findRemoteAccessIntegration(),
    // AWS 읽기 연결(13-342 · 리뷰 R-288) — 자격 표시 · 청구액 수집 갈래 · 연결할 계약 없는 계정 수
    cloudCredentialView(ctx),
    cloudBillLine(),
    countUnlinkedCloudAccounts(),
    // 보안 교육 이수 · 서약(리뷰 R-244) · 업무 도구(리뷰 R-293) · 임직원(리뷰 R-300) — 기능이 켜졌을 때만(서버가 판단)
    getTrainingSyncLines(ctx),
    listSeatConnections(ctx),
    // 백업 시각 수집(리뷰 R-291) · 외부 공개 판정(리뷰 R-271) — 권한이 없을 때만 갈래
    cloudBackupDenied(),
    isFeatureOn(ctx.features, 'public-servers') ? cloudExposureDenied() : Promise.resolve(false),
    getPeopleSyncLine(ctx),
    // 메신저 연결(13-281 · 리뷰 R-234) — 알림 · 메신저 탭에서 옮김
    getMessengerStatus(ctx),
    // 줄의 상태 태그 · 마지막 성공은 R-314 한 틀 값으로(리뷰 450) — 상세 값(공급자 · 갈래 · 키)은 위에서 읽은 것
    integrationsOf(ctx),
    // "Microsoft" 줄(리뷰 R-316) — PC 관리 갈래(Intune 일 때만) · 임직원 갈래는 공급자마다 좁힌 실행 기록
    intuneSetup(),
    getPeopleSyncLine(ctx, undefined, { provider: 'MICROSOFT' }),
    getPeopleSyncLine(ctx, undefined, { provider: 'GOOGLE', excluded: false }),
  ])
  const st = new Map(lines.map((l) => [l.key, l.status]))
  const ms = seatLines.find((l) => l.provider === 'MICROSOFT') ?? null
  const google = seatLines.filter((l) => l.provider === 'GOOGLE')
  const endpointStatus = st.get('endpoint') ?? null
  // Intune 이고 Microsoft 줄이 있으면 PC 관리는 그 줄의 갈래 — 따로 있던 "PC 관리 프로그램" 줄은 그리지 않는다
  const pc = ms && intune && endpointStatus ? { status: endpointStatus, ...intune } : null
  // Microsoft 연결 정보가 있으면 임직원 상태는 갈래로 — Google 쪽은 Google 줄 아래 한 줄(그 공급자 기록만)
  const msPeople = !!ms?.connection
  const googlePeople = msPeople && google[0]?.connection && peopleGoogle ? peopleGoogle : null
  // 이름 줄만 두는 연결 — 링크가 가는 화면의 기능이 꺼졌으면 줄도 없다
  const nameOnly = endpointText.nameOnly.map((x) => x.href).filter((href) => {
    const f = featureOfPath(href)
    return !f || isFeatureOn(ctx.features, f)
  })

  return (
    <section className="settings">
      <AdminSettingsHead head={head} current="/settings/admin/integrations" locale={locale} />
      <Integrations
        status={{ endpoint: pc ? null : endpointStatus, cloud: st.get('cloud') ?? null }}
        endpoint={endpoint} cloud={cloud} credential={credential} bill={bill} backupDenied={backupDenied} exposureDenied={exposureDenied}
        unlinked={unlinked} remote={remote}
        extra={(
          <>
            <TrainingSyncLines lines={sync} status={{ TRAINING: st.get('training'), PLEDGE: st.get('pledge') }} />
            {ms && <MicrosoftLine line={ms} pc={pc} people={<PeopleSyncBranch line={peopleMs} />} />}
            <SeatSyncLines lines={google} />
            {msPeople
              ? googlePeople && <PeopleSyncLine line={googlePeople} status={peopleStatusOf(googlePeople)} />
              : <PeopleSyncLine line={peopleLine} status={st.get('people') ?? null} />}
            {st.has('release') && <ReleaseCheckRow r={head.release} status={st.get('release')!} />}
            <NameOnlyLines locale={locale} shown={nameOnly} />
            {/* 화면에서 바꾸는 연결은 메신저 하나 — 구분선 아래 입력 칸과 함께 둔다(알림 · 메신저 탭에서 옮김) */}
            <MessengerBox status={messenger} editable={canAssignNotification(ctx)} />
          </>
        )}
      />
    </section>
  )
}
