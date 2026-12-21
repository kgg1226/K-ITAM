// 모든 DB 테스트가 쓰는 정리 함수. 테이블을 더할 때 고칠 자리가 한 곳이어야
// 자식부터 지우는 순서를 빠뜨리지 않는다 — 룰북 07 의 23번.
//
// 외래키가 Restrict 이므로 순서가 틀리면 그 자리에서 실패한다. TRUNCATE CASCADE 를
// 쓰지 않는 이유도 같다 — 참조하는 테이블까지 조용히 비운다.
import { prisma } from '@/core/infra/db'

export async function cleanDb(): Promise<void> {
  // 첨부가 자산과 계약을 모두 물고 있으므로 가장 먼저 지운다.
  await prisma.attachment.deleteMany()
  // 비용 (층 2)
  await prisma.costAccrual.deleteMany()
  await prisma.payment.deleteMany()
  await prisma.contractTarget.deleteMany()
  await prisma.contract.deleteMany()
  // 소프트웨어·계정 (층 1) — 요청이 계정 · 플랜 · 소프트웨어 · 사람을 물고 있으므로 가장 먼저 지운다(단계 U-5)
  await prisma.accountRequest.deleteMany()
  // 직무 기본 라이선스(단계 U-8) — 소프트웨어 · 플랜 · 직무를 물고 있다
  await prisma.jobDefaultPlan.deleteMany()
  await prisma.sharedAccountAccess.deleteMany()
  await prisma.softwareAccount.deleteMany()
  // 플랜보다 먼저 — 플랜 → 달별 줄은 Restrict(지난 달 줄이 있으면 플랜을 지울 수 없다, 13-121)
  await prisma.planSeatMonth.deleteMany()
  await prisma.licensePlan.deleteMany()
  await prisma.softwareReview.deleteMany()
  await prisma.software.deleteMany()
  // 실사·가져오기 (층 2, 단계 7) — 실사 항목이 자산을 물고 있으므로 자산보다 먼저 지운다
  await prisma.auditItem.deleteMany()
  await prisma.auditRound.deleteMany()
  await prisma.importConflict.deleteMany()
  await prisma.importBatch.deleteMany()
  await prisma.exportSnapshot.deleteMany()
  // 의견(리뷰 R-46) — 다른 표를 물지 않는다
  await prisma.feedback.deleteMany()
  await prisma.storedFile.deleteMany()
  // 접속 위치 기록(리뷰 R-195) — 사람 · 자산을 물고 있어 둘보다 먼저
  await prisma.accessLocation.deleteMany()
  // 지원 종료 (층 2) — eolReview 가 자산을 물고 있으므로 자산보다 먼저 지운다
  await prisma.eolReview.deleteMany()
  await prisma.osEol.deleteMany()
  await prisma.hwSupport.deleteMany()
  // 자산 (층 1)
  // PC 보안 상태(리뷰 R-231) — 자산을 물고 있으므로 자산보다 먼저
  await prisma.endpointStatus.deleteMany()
  await prisma.domainCheck.deleteMany()
  await prisma.endpointCollectRun.deleteMany()
  // 클라우드 목록 대조(리뷰 R-233) — 목록에 없음은 자산을 물고 있으므로 자산보다 먼저
  await prisma.cloudMissing.deleteMany()
  await prisma.cloudSyncRun.deleteMany()
  await prisma.cloudResource.deleteMany()
  await prisma.assetEvent.deleteMany()
  await prisma.asset.deleteMany()
  // 임직원·조직 (층 0)
  await prisma.changeLog.deleteMany()
  await prisma.deployRecord.deleteMany()
  await prisma.personDisposal.deleteMany()
  // 보안 서약 · 교육 이수(리뷰 R-238) — 사람을 물고 있어 사람 앞에
  await prisma.securityPledge.deleteMany()
  await prisma.trainingCompletion.deleteMany()
  await prisma.person.deleteMany()
  // 근무지(리뷰 R-195) — 사람이 물고 있어 사람 뒤에
  await prisma.workLocation.deleteMany()
  await prisma.org.deleteMany()
  await prisma.jobRole.deleteMany()
  // 분류 (층 0)
  await prisma.attrDef.deleteMany()
  await prisma.classification.deleteMany()
  // 설정 — 자산번호 카운터가 다음 파일에 섞이지 않게 한다
  await prisma.appSetting.deleteMany()
  await prisma.fxRate.deleteMany()
  // 소비자물가(리뷰 R-101) — 내년 예상의 마지막 근거라 남으면 다음 파일의 인상률이 달라진다
  await prisma.cpiRate.deleteMany()
  // 관계가 없는 기록 표. 아직 쓰는 모듈이 없어도 비워 둔다 — 단계 5·6 에서
  // 쓰기 시작할 때 다른 테스트에 행이 새는 것을 미리 막는다.
  await prisma.loginLog.deleteMany()
  await prisma.logReview.deleteMany()
  await prisma.periodicCheck.deleteMany()
  await prisma.networkMapVersion.deleteMany()
  // 접근 통제 (단계 6) — login_log 가 기기를 물고 있으므로 그 뒤에 지운다
  await prisma.deviceCookie.deleteMany()
  await prisma.block.deleteMany()
  await prisma.permissionChange.deleteMany()
  // 개인 설정 (단계 U-6) — 끈 알림이 다음 파일의 받는 사람을 바꾸지 않게 비운다
  await prisma.notificationMute.deleteMany()
  await prisma.userPref.deleteMany()
  // 권한 그룹 (단계 U-3) — 소속이 그룹을 RESTRICT 로 물고 있으므로 소속부터 지운다. 마이그레이션이 만든 "자산 담당자" 도
  // 지운다 — 그 그룹이 필요한 테스트는 스스로 만든다(테스트끼리 그룹 구성이 새지 않게).
  await prisma.userPermGroup.deleteMany()
  await prisma.userPermGrant.deleteMany()
  await prisma.permGroupGrant.deleteMany()
  await prisma.permGroup.deleteMany()
  await prisma.ipRestrictedUser.deleteMany()
  await prisma.ipAllowlist.deleteMany()
  await prisma.ipSetting.deleteMany()
  // 알림함은 알림을 지우면 따라 지워지지만(외래 키), 순서를 드러내려고 먼저 지운다. 받는 계정은 관계가 없다.
  await prisma.loginLock.deleteMany()
  await prisma.notificationInbox.deleteMany()
  await prisma.notificationReceiver.deleteMany()
  await prisma.notificationLog.deleteMany()
  // user·session 은 지우지 않는다. 시드로 만든 시스템 운영자가 살아 있어야 한다.
}
