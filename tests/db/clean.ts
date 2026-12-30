// 모든 DB 테스트가 쓰는 정리 함수. 테이블을 더할 때 고칠 자리가 한 곳이어야
// 자식부터 지우는 순서를 빠뜨리지 않는다 — 룰북 07 의 23번.
//
// 외래키가 Restrict 이므로 순서가 틀리면 그 자리에서 실패한다. TRUNCATE CASCADE 를
// 쓰지 않는 이유도 같다 — 참조하는 테이블까지 조용히 비운다.
import { prisma } from '@/core/infra/db'

/**
 * 표 하나를 지운다. 실패하면 **어느 표에서 막혔는지** 오류 첫 줄에 적는다(리뷰 R-286) — 외래 키 오류(P2003)만으로는
 * 막힌 표를 찾으려고 로그를 거꾸로 읽어야 했다. 대개 그 표를 무는 자식 표가 이 순서에서 빠졌거나 뒤에 있거나,
 * 시간 제한으로 끊긴 앞 테스트가 아직 행을 쓰고 있는 경우다.
 */
async function wipe(table: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
  } catch (e) {
    const why = e instanceof Error ? e.message.split('\n').filter(Boolean).slice(-1)[0] : String(e)
    throw new Error(`cleanDb: ${table} 를 지우지 못했습니다 — 이 표를 무는 표가 정리 순서에서 빠졌거나 뒤에 있습니다. (${why})`, { cause: e })
  }
}

export async function cleanDb(): Promise<void> {
  // 첨부가 자산과 계약을 모두 물고 있으므로 가장 먼저 지운다.
  // 핵심 자산 복구 계획(리뷰 R-256) — 절차 문서로 첨부를 물고 있으므로 첨부보다 먼저
  await wipe('siteWork', () => prisma.siteWork.deleteMany())
  await wipe('violationCase', () => prisma.violationCase.deleteMany())
  await wipe('incidentDrill', () => prisma.incidentDrill.deleteMany())
  await wipe('recoveryPlan', () => prisma.recoveryPlan.deleteMany())
  await wipe('recoveryTest', () => prisma.recoveryTest.deleteMany())
  await wipe('attachment', () => prisma.attachment.deleteMany())
  // 비용 (층 2)
  await wipe('costAccrual', () => prisma.costAccrual.deleteMany())
  await wipe('payment', () => prisma.payment.deleteMany())
  await wipe('contractTarget', () => prisma.contractTarget.deleteMany())
  await wipe('contractSecurity', () => prisma.contractSecurity.deleteMany())
  await wipe('contract', () => prisma.contract.deleteMany())
  // 소프트웨어·계정 (층 1) — 요청이 계정 · 플랜 · 소프트웨어 · 사람을 물고 있으므로 가장 먼저 지운다(단계 U-5)
  await wipe('accountRequest', () => prisma.accountRequest.deleteMany())
  // 직무 기본 라이선스(단계 U-8) — 소프트웨어 · 플랜 · 직무를 물고 있다
  await wipe('jobDefaultPlan', () => prisma.jobDefaultPlan.deleteMany())
  await wipe('sharedAccountAccess', () => prisma.sharedAccountAccess.deleteMany())
  await wipe('softwareAccount', () => prisma.softwareAccount.deleteMany())
  // 플랜보다 먼저 — 플랜 → 달별 줄은 Restrict(지난 달 줄이 있으면 플랜을 지울 수 없다, 13-121)
  await wipe('planSeatMonth', () => prisma.planSeatMonth.deleteMany())
  // 업무 도구 시트 자동 반영(리뷰 R-293) — SKU 연결이 플랜을, 이메일 연결이 사람을 문다
  await wipe('seatSyncSku', () => prisma.seatSyncSku.deleteMany())
  await wipe('seatSyncEmailLink', () => prisma.seatSyncEmailLink.deleteMany())
  await wipe('unlistedAppRun', () => prisma.unlistedAppRun.deleteMany())
  await wipe('unlistedApp', () => prisma.unlistedApp.deleteMany())
  await wipe('seatSyncUnmatched', () => prisma.seatSyncUnmatched.deleteMany())
  await wipe('seatSyncRun', () => prisma.seatSyncRun.deleteMany())
  await wipe('seatSyncConnection', () => prisma.seatSyncConnection.deleteMany())
  await wipe('peopleSyncSeen', () => prisma.peopleSyncSeen.deleteMany())
  await wipe('peopleSyncExcluded', () => prisma.peopleSyncExcluded.deleteMany())
  await wipe('peopleSyncCheck', () => prisma.peopleSyncCheck.deleteMany())
  await wipe('peopleSyncHidden', () => prisma.peopleSyncHidden.deleteMany())
  await wipe('peopleSyncRun', () => prisma.peopleSyncRun.deleteMany())
  await wipe('licensePlan', () => prisma.licensePlan.deleteMany())
  await wipe('softwareReview', () => prisma.softwareReview.deleteMany())
  await wipe('software', () => prisma.software.deleteMany())
  // 실사·가져오기 (층 2, 단계 7) — 실사 항목이 자산을 물고 있으므로 자산보다 먼저 지운다
  await wipe('auditItem', () => prisma.auditItem.deleteMany())
  await wipe('auditRound', () => prisma.auditRound.deleteMany())
  await wipe('importConflict', () => prisma.importConflict.deleteMany())
  await wipe('importBatch', () => prisma.importBatch.deleteMany())
  await wipe('exportSnapshot', () => prisma.exportSnapshot.deleteMany())
  // 의견(리뷰 R-46) — 다른 표를 물지 않는다
  await wipe('feedback', () => prisma.feedback.deleteMany())
  await wipe('storedFile', () => prisma.storedFile.deleteMany())
  // 접속 위치 기록(리뷰 R-195) — 사람 · 자산을 물고 있어 둘보다 먼저
  await wipe('accessLocation', () => prisma.accessLocation.deleteMany())
  // 지원 종료 (층 2) — eolReview 가 자산을 물고 있으므로 자산보다 먼저 지운다
  await wipe('eolReview', () => prisma.eolReview.deleteMany())
  await wipe('osEol', () => prisma.osEol.deleteMany())
  await wipe('hwSupport', () => prisma.hwSupport.deleteMany())
  // 자산 (층 1)
  // PC 보안 상태(리뷰 R-231) — 자산을 물고 있으므로 자산보다 먼저
  await wipe('endpointStatus', () => prisma.endpointStatus.deleteMany())
  await wipe('domainCheck', () => prisma.domainCheck.deleteMany())
  await wipe('endpointCollectRun', () => prisma.endpointCollectRun.deleteMany())
  // 클라우드 목록 대조(리뷰 R-233) — 목록에 없음은 자산을 물고 있으므로 자산보다 먼저
  await wipe('cloudMissing', () => prisma.cloudMissing.deleteMany())
  await wipe('cloudLinkDismiss', () => prisma.cloudLinkDismiss.deleteMany())
  await wipe('cloudSyncRun', () => prisma.cloudSyncRun.deleteMany())
  await wipe('cloudBill', () => prisma.cloudBill.deleteMany())
  await wipe('cloudBackup', () => prisma.cloudBackup.deleteMany())
  await wipe('cloudExposure', () => prisma.cloudExposure.deleteMany())
  await wipe('cloudMap', () => prisma.cloudMap.deleteMany())
  await wipe('cloudAccount', () => prisma.cloudAccount.deleteMany())
  await wipe('cloudCredential', () => prisma.cloudCredential.deleteMany())
  await wipe('slackConnection', () => prisma.slackConnection.deleteMany())
  await wipe('cloudResource', () => prisma.cloudResource.deleteMany())
  await wipe('assetEvent', () => prisma.assetEvent.deleteMany())
  await wipe('publicCandidate', () => prisma.publicCandidate.deleteMany())
  await wipe('asset', () => prisma.asset.deleteMany())
  // 임직원·조직 (층 0)
  await wipe('changeLog', () => prisma.changeLog.deleteMany())
  await wipe('deployRecord', () => prisma.deployRecord.deleteMany())
  await wipe('osUpdateRecord', () => prisma.osUpdateRecord.deleteMany())
  await wipe('releaseCheck', () => prisma.releaseCheck.deleteMany())
  await wipe('personDisposal', () => prisma.personDisposal.deleteMany())
  // 보안 서약 · 교육 이수(리뷰 R-238) — 사람을 물고 있어 사람 앞에
  await wipe('trainingSyncUnknown', () => prisma.trainingSyncUnknown.deleteMany())
  await wipe('trainingSyncRun', () => prisma.trainingSyncRun.deleteMany())
  await wipe('securityPledge', () => prisma.securityPledge.deleteMany())
  await wipe('trainingCompletion', () => prisma.trainingCompletion.deleteMany())
  await wipe('person', () => prisma.person.deleteMany())
  // 근무지(리뷰 R-195) — 사람이 물고 있어 사람 뒤에
  await wipe('workLocation', () => prisma.workLocation.deleteMany())
  await wipe('installLocation', () => prisma.installLocation.deleteMany())
  await wipe('org', () => prisma.org.deleteMany())
  await wipe('jobRole', () => prisma.jobRole.deleteMany())
  // 분류 (층 0)
  await wipe('attrDef', () => prisma.attrDef.deleteMany())
  await wipe('classification', () => prisma.classification.deleteMany())
  // 설정 — 자산번호 카운터가 다음 파일에 섞이지 않게 한다
  await wipe('appSetting', () => prisma.appSetting.deleteMany())
  await wipe('fxRate', () => prisma.fxRate.deleteMany())
  // 소비자물가(리뷰 R-101) — 내년 예상의 마지막 근거라 남으면 다음 파일의 인상률이 달라진다
  await wipe('cpiRate', () => prisma.cpiRate.deleteMany())
  // 관계가 없는 기록 표. 아직 쓰는 모듈이 없어도 비워 둔다 — 단계 5·6 에서
  // 쓰기 시작할 때 다른 테스트에 행이 새는 것을 미리 막는다.
  await wipe('loginLog', () => prisma.loginLog.deleteMany())
  await wipe('logReview', () => prisma.logReview.deleteMany())
  await wipe('periodicCheck', () => prisma.periodicCheck.deleteMany())
  await wipe('periodicCheckTarget', () => prisma.periodicCheckTarget.deleteMany())
  await wipe('piAccessLog', () => prisma.piAccessLog.deleteMany())
  await wipe('networkMapVersion', () => prisma.networkMapVersion.deleteMany())
  // 접근 통제 (단계 6) — login_log 가 기기를 물고 있으므로 그 뒤에 지운다
  await wipe('deviceCookie', () => prisma.deviceCookie.deleteMany())
  // 멀티 디바이스(리뷰 R-292) — 등록 기기 · 코드 · 패스키. 켜진 설정과 함께 남으면 다음 파일의 로그인이 기기 확인으로 간다
  await wipe('deviceCode', () => prisma.deviceCode.deleteMany())
  await wipe('deviceKey', () => prisma.deviceKey.deleteMany())
  await wipe('passkey', () => prisma.passkey.deleteMany())
  await wipe('block', () => prisma.block.deleteMany())
  await wipe('permissionChange', () => prisma.permissionChange.deleteMany())
  // 개인 설정 (단계 U-6) — 끈 알림이 다음 파일의 받는 사람을 바꾸지 않게 비운다
  await wipe('notificationMute', () => prisma.notificationMute.deleteMany())
  await wipe('userPref', () => prisma.userPref.deleteMany())
  // 권한 그룹 (단계 U-3) — 소속이 그룹을 RESTRICT 로 물고 있으므로 소속부터 지운다. 마이그레이션이 만든 "자산 담당자" 도
  // 지운다 — 그 그룹이 필요한 테스트는 스스로 만든다(테스트끼리 그룹 구성이 새지 않게).
  await wipe('userPermGroup', () => prisma.userPermGroup.deleteMany())
  await wipe('userPermGrant', () => prisma.userPermGrant.deleteMany())
  await wipe('permGroupGrant', () => prisma.permGroupGrant.deleteMany())
  await wipe('permGroup', () => prisma.permGroup.deleteMany())
  await wipe('ipRestrictedUser', () => prisma.ipRestrictedUser.deleteMany())
  await wipe('ipAllowlist', () => prisma.ipAllowlist.deleteMany())
  await wipe('ipSetting', () => prisma.ipSetting.deleteMany())
  // 알림함은 알림을 지우면 따라 지워지지만(외래 키), 순서를 드러내려고 먼저 지운다. 받는 계정은 관계가 없다.
  await wipe('loginLock', () => prisma.loginLock.deleteMany())
  await wipe('notificationInbox', () => prisma.notificationInbox.deleteMany())
  await wipe('notificationReceiver', () => prisma.notificationReceiver.deleteMany())
  await wipe('notificationLog', () => prisma.notificationLog.deleteMany())
  // user·session 은 지우지 않는다. 시드로 만든 시스템 운영자가 살아 있어야 한다.
  // 설치한 날(03-flows 26 "설치한 날", 13-395 · 리뷰 R-341)은 가장 먼저 생성된 로그인 계정의 생성일이다. 테스트가 만든 계정은 실제 시각으로
  // 생성되어 테스트의 고정 시각(예 2026-12-17)보다 늦을 수 있으므로, 오래전에 설치한 것으로 두는 기준 계정 하나를 둔다(권한 없는 USER).
  // 새 설치를 보는 테스트는 계정 전체의 생성일을 그 시각으로 옮기고, 다음 정리가 기준 계정을 되돌린다
  await prisma.user.upsert({
    where: { id: INSTALL_ANCHOR },
    create: { id: INSTALL_ANCHOR, email: 'install-anchor@example.com', name: '설치 기준', createdAt: INSTALLED_LONG_AGO },
    update: { createdAt: INSTALLED_LONG_AGO },
  })
}

/** 설치 기준 계정(위) — 2년보다 훨씬 앞에 설치한 것으로 둔다 */
export const INSTALL_ANCHOR = 'test-install-anchor'
const INSTALLED_LONG_AGO = new Date('2020-01-01T00:00:00Z')
