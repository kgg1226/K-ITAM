import { describe, expect, it } from 'vitest'
import { asSuper } from '@/tests/ctx'
// 메뉴 검사만 런타임 값을 읽는다 — 번호는 코드에 흩어져 있고 합쳐 본 뒤에야 충돌이 드러난다.
import { NAV_GROUPS, NAV_SECTIONS, PROFILE_MENU_FROM, allNavs, navGroupOf, navSections, profileMenuOf, sectionOf } from '@/core/slots'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { readDoc } from './doc-text'

const ROOT = process.cwd()

/**
 * 층의 정본은 **`CLAUDE.md` 의 "모듈 층" 목록**이다. 여기에 표를 복사해 두면 어긋난다 —
 * 실제로 층을 재배치할 때 문서 세 곳만 고치고 이 파일의 표를 빠뜨려, 설계대로 쓴 호출을
 * 층 검사가 거부하는 상태가 됐다. 잘못된 가드는 없는 가드보다 나쁘다.
 *
 * 아직 폴더가 없는 모듈도 층을 알아야 한다. 스키마에는 그 모듈의 테이블이 이미 있을 수
 * 있고(단계 4-A 의 cost), 그때 낮은 층이 그 테이블을 읽는 것을 막아야 한다.
 */
function declaredLayers(): Record<string, number> {
  const md = readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8')
  const block = /## 모듈 층\n([\s\S]*?)\n\n/.exec(md)
  if (!block) throw new Error('CLAUDE.md 에서 "모듈 층" 목록을 찾지 못했다')
  const out: Record<string, number> = {}
  for (const line of block[1].split('\n')) {
    const m = /^-\s*([0-3]):\s*(.+)$/.exec(line.trim())
    if (!m) continue
    for (const name of m[2].split(',')) out[name.trim()] = Number(m[1])
  }
  if (Object.keys(out).length === 0) throw new Error('모듈 층 목록이 비어 있다')
  return out
}

/** 각 모듈 폴더의 slot.ts 에 적힌 층. 정본과 어긋나면 아래에서 실패한다. */
function slotLayers(): Record<string, number> {
  const out: Record<string, number> = {}
  for (const name of readdirSync(join(ROOT, 'modules'))) {
    const slot = join(ROOT, 'modules', name, 'slot.ts')
    if (!existsSync(slot)) continue
    const m = /layer:\s*([0-3])/.exec(readFileSync(slot, 'utf8'))
    if (m) out[name] = Number(m[1])
  }
  return out
}

const LAYER = declaredLayers()
const SLOT_LAYER = slotLayers()

/**
 * 다른 모듈의 테이블로 건너가는 Prisma relation 필드 → 그 테이블을 소유한 모듈.
 *
 * Prisma 는 관계의 양쪽 필드를 모두 요구하므로 **외래키를 지키면서 역관계만 뺄 수는 없다.**
 * 그래서 `Asset.contractTargets` 처럼 낮은 층이 높은 층 테이블을 읽는 길이 스키마에 깔린다.
 * import 검사는 `include: { contractTargets: true }` 를 잡지 못한다 — 문자열이 아니라 객체 키다.
 */
const CROSS_RELATION: Record<string, string> = {
  contractTargets: 'cost',
  // attachment 는 자산과 계약을 모두 물고 있다. 층 1 이 `include: { contract: true }`
  // 한 줄로 cost 테이블을 읽을 수 있던 길이다 (4-C 리뷰 높음 5).
  contract: 'cost',
  targets: 'cost',
  payments: 'cost',
  accruals: 'cost',
  accounts: 'account',
  responsibleSharedAccounts: 'account',
  accesses: 'account',
  plans: 'account',
  // Asset.eolReviews — 층 1 이 `include: { eolReviews: true }` 로 eol 표를 읽는 길이다.
  eolReviews: 'eol',
  // Asset.auditItems — 층 1 이 실사 표를 읽는 길이다(단계 7).
  auditItems: 'inventory-audit',
}

/**
 * **표를 소유한 모듈.** `prisma.<표>` 를 직접 쓸 수 있는 곳은 그 표의 주인과 core 뿐이다.
 *
 * import 검사와 `CROSS_RELATION` 으로는 이것을 잡지 못한다 — 남의 모듈을 import 하지
 * 않고 `prisma.asset.findMany()` 한 줄만 써도 모듈 경계가 뚫린다. step-4.md 의 함정 7 에
 * 적어 두고도 가드가 없어, 단계 5-B 에서 일부러 넣어 본 위반이 12건 전부 초록이었다
 * (07-pitfalls 45).
 *
 * **스키마의 모든 모델이 여기나 `CORE_TABLE`·`SHARED_TABLE` 중 한 곳에 있어야 한다**(리뷰 01 R-12).
 * 처음에는 "여기 없는 표는 core 소유로 본다" 고 적어 두고 검사는 목록에 없는 표를 그냥 넘겼다 —
 * 표 15개가 빠져 있었고, 층 1 모듈이 cost 의 환율표를 읽어도 초록이었다. 표를 새로 만들고 주인을
 * 적지 않으면 그날부터 검사 밖이다. 이제는 적지 않으면 빨개진다(07-pitfalls 56).
 */
const TABLE_OWNER: Record<string, string> = {
  classification: 'classification',
  attrDef: 'classification',
  person: 'directory',
  org: 'directory',
  jobRole: 'directory',
  personDisposal: 'directory',
  // 보안 서약 · 교육 이수(리뷰 R-238)
  securityPledge: 'directory',
  trainingCompletion: 'directory',
  // 보안 교육 · 서약 자동 수집 실행 기록 · 등록되지 않은 이메일(리뷰 R-244)
  trainingSyncRun: 'directory',
  // 업무 도구 시트 자동 반영(리뷰 R-293) — 계정 원장 쪽
  seatSyncRun: 'account',
  seatSyncSku: 'account',
  seatSyncEmailLink: 'account',
  seatSyncUnmatched: 'account',
  trainingSyncUnknown: 'directory',
  // 임직원 자동 반영(리뷰 R-300) — 보인 시각 · 대상 아님 · 확인 필요 · 실행 기록
  peopleSyncSeen: 'directory',
  peopleSyncExcluded: 'directory',
  peopleSyncCheck: 'directory',
  peopleSyncHidden: 'directory',
  unlistedApp: 'account',
  unlistedAppRun: 'account',
  peopleSyncRun: 'directory',
  // 근무지(리뷰 R-195) — 사람 머리의 칸이 고르는 목록
  workLocation: 'directory',
  installLocation: 'lifecycle',
  asset: 'lifecycle',
  assetEvent: 'lifecycle',
  attachment: 'lifecycle',
  // 핵심 자산 복구 계획 · 테스트 기록(리뷰 R-256) — 자산 곁의 표
  recoveryPlan: 'lifecycle',
  recoveryTest: 'lifecycle',
  siteWork: 'lifecycle',
  // 보안 위반 조치(리뷰 R-277) — 수집 작업이 열고 닫는 판정 기록 · 조치 칸
  violationCase: 'loss',
  // 사고 대응 모의훈련(리뷰 R-289) — 훈련 신고 · 판정 기록. 자산 칸은 건드리지 않는다
  incidentDrill: 'loss',
  networkMapVersion: 'asset-map',
  software: 'account',
  licensePlan: 'account',
  softwareAccount: 'account',
  accountRequest: 'account',
  jobDefaultPlan: 'account',
  sharedAccountAccess: 'account',
  // 플랜의 달별 좌석 · 단가(리뷰 R-38, 03-decisions 13-125) — 좌석 · 단가를 바꾸는 account 가 같은 트랜잭션에서 쓴다. 원화는 cost 가 읽을 때 센다
  planSeatMonth: 'account',
  softwareReview: 'account',
  contractSecurity: 'cost',
  contract: 'cost',
  contractTarget: 'cost',
  payment: 'cost',
  costAccrual: 'cost',
  osEol: 'eol',
  hwSupport: 'eol',
  eolReview: 'eol',
  auditRound: 'inventory-audit',
  auditItem: 'inventory-audit',
  importBatch: 'integrity',
  importConflict: 'integrity',
  exportSnapshot: 'evidence',
  // 의견(리뷰 R-46) — 의견 보내기 · 의견함
  feedback: 'feedback',
  // 접근 통제 — 화면과 판단은 ip-guard, 요청마다 도는 집행은 core/app/access(core 는 어느 표든 쓴다)
  ipAllowlist: 'ip-guard',
  ipSetting: 'ip-guard',
  block: 'ip-guard',
  loginLog: 'ip-guard',
  // 로그 점검 기록(리뷰 R-177, 03-flows 25) — 로그인 이력 화면과 같은 자리
  logReview: 'ip-guard',
  // 접속 위치 기록(리뷰 R-195, 03-flows 30) — 로그인 이력과 같은 권한 · 보관 기간
  accessLocation: 'ip-guard',
  deviceCookie: 'ip-guard',
  // 환율 — 수집은 core/app/fx, 계약 환율을 채우는 것은 cost
  fxRate: 'cost',
  // 소비자물가 상승률(리뷰 R-101, 03-decisions 13-189) — 수집 작업 cpi-collect 와 내년 예상이 모두 cost 다
  cpiRate: 'cost',
}

/**
 * **core 가 소유하는 표.** 모듈은 prisma 로 직접 쓰지 않고 core/app 의 창구를 부른다. 이유를 한 줄씩.
 */
const CORE_TABLE: Record<string, string> = {
  user: '로그인 계정(Better Auth). 이름·이메일은 core/app/account/names.ts 로 읽는다(2026-11-09 결정 — 공용으로 열지 않는다)',
  session: '로그인 세션(Better Auth). 라이브러리가 관리한다',
  account: '로그인 수단(Better Auth). 라이브러리가 관리한다',
  verification: '확인 토큰(Better Auth). 라이브러리가 관리한다',
  permissionChange: '권한 변경 이력. 권한을 바꾸는 core/app/access 의 권한 창구만 쓴다(07-permissions "ISMS-P 관점")',
  permGroup: '권한 그룹. requireCtx() 가 요청마다 읽어 실제 권한을 Ctx 에 싣는다 — core/app/access 의 권한 창구만 쓴다(02-data-model "권한 그룹 넷")',
  permGroupGrant: '권한 그룹이 항목마다 주는 단계. permGroup 과 같다',
  userPermGroup: '사람의 그룹 소속. permGroup 과 같다',
  userPermGrant: '개별 추가 권한. permGroup 과 같다',
  ipRestrictedUser: 'IP 제한 대상. requireCtx() · 로그인 훅 · proxy 가 읽으므로 core 에 둔다(02-data-model "접근 통제 표는 core 에 둔다")',
  storedFile: '파일 저장소의 DB 구현. FileStore 창구(core/infra/file-store.ts)로만 쓴다',
  notificationLog: '알림 기록. core/app/notify 의 notify() 로 만들고, 일이 끝났다는 표시는 같은 곳의 resolveNotices() 로만 한다(03-decisions 13-28)',
  loginLock: '로그인을 막은 계정. 퇴사 처리가 core/app/account/lock.ts 의 창구로 넣고, 로그인 뒤처리(core/app/access/sign-in)가 읽는다(03-flows 18)',
  notificationReceiver: '알림 받는 계정. 시스템 운영자가 core/app/notify 의 받는 계정 창구로만 정한다(03-flows 17)',
  notificationInbox: '알림함. notify() 가 알림과 한 트랜잭션에서 만들고, 읽음은 core/app/notify 의 알림함 창구로만 고친다',
  notificationMute: '끈 알림. 본인이 core/app/settings 의 받을 알림 창구로 끄고, notify() 가 받는 사람을 고를 때 읽는다(03-flows 17)',
  userPref: '개인 설정(닫아 둔 화면 안내). 본인이 core/app/settings 의 창구로만 고친다',
  changeLog: '변경 이력. core/app/record/change-log 의 writeChangeLog() 로만 쓴다',
  seatSyncConnection: '업무 도구 연결 정보(02-data-model, 13-349 · 13-357 ④ · 리뷰 R-300). 업무 도구 시트 자동 반영(account)과 임직원 자동 반영(directory)이 함께 읽어 core/app/workspace/connection 창구로만 쓴다',
  releaseCheck: '공개 버전 목록 확인 상태(02-data-model, 13-315 · 리뷰 R-267). 매일 작업 release-check 가 core/app/release 로만 쓰고, 관리자 설정 머리 · 오늘 할 일이 같은 창구로 읽는다',
  osUpdateRecord: '서버 OS 업데이트 적용 기록(02-data-model, 13-312 · 리뷰 R-264). 서버 명령 os:record 가 core/app/record/os-update 로만 쓰고, 정기 점검 줄이 같은 창구로 읽는다',
  deployRecord: '운영 배포 기록(02-data-model, 13-304 · 리뷰 R-258). 서버 명령 deploy:record 가 core/app/record/deploy-record 로만 쓰고, 월간 내보내기가 같은 창구로 읽는다',
  endpointStatus: 'PC 보안 상태(02-data-model, 13-278 · 리뷰 R-231). 자산과 같은 자리 — core/app/endpoint 가 매일 수집으로 쓰고 자산 상세 · 목록 · 오늘 할 일이 읽는다',
  endpointCollectRun: 'PC 보안 상태 수집 실행 기록(13-278). core/app/endpoint 만 쓰고 외부 연동 줄이 읽는다',
  domainCheck: '도메인 · 인증서 자동 확인 상태(02-data-model, 13-283 · 리뷰 R-237). 자산과 같은 자리 — core/app/domain-check 가 매일 확인으로 쓰고 자산 상세 · 양식 · 목록 · 오늘 할 일이 읽는다',
  cloudResource: '클라우드 자원 목록(02-data-model, 13-280 · 리뷰 R-233). core/app/cloud 가 매일 대조로 바꿔 쓰고 결과 화면 · 일괄 등록이 읽는다',
  cloudMissing: '목록에 없음 표시(13-280). 자산과 같은 자리 — core/app/cloud 가 쓰고 자산 목록 태그 · 거르기 · 상세 머리 · 오늘 할 일이 읽는다',
  cloudSyncRun: '클라우드 목록 대조 실행 기록(13-280). core/app/cloud 만 쓰고 결과 화면 머리 · 외부 연동 줄이 읽는다',
  cloudLinkDismiss: '연결 후보에서 뺀 짝(03-flows 31 · 13-313 · 리뷰 R-265). 자산과 같은 자리 — core/app/cloud/link 만 읽고 쓰고, lifecycle 의 "다른 자원" 은 그 창구를 부른다',
  piAccessLog: '개인정보 접속기록(02-data-model, 03-flows 36 · 13-289 · 리뷰 R-243). 임직원 목록 · 상세(directory)와 즉시 내보내기(evidence)가 core/app/record/pi-access 로만 쓰고, 기록 묶음의 탭이 같은 창구로 읽는다',
  periodicCheckTarget: '정기 점검 대상 판정 기록(02-data-model, 13-346 · 리뷰 R-278). 매일 작업 check-targets 가 core/app/record/periodic-check 로만 쓰고, 정기 점검 줄이 같은 창구로 읽는다',
  periodicCheck: '정기 점검 기록(03-flows 26 · 리뷰 R-188). 업무가 로그인 이력 · 내보내기 · 실사에 걸쳐 core/app/record/periodic-check 만 읽고 쓴다(02-data-model — log_review 옆)',
  cloudMap: '클라우드 네트워크 구성도 재료(03-flows 43 · 리뷰 R-294). core/app/cloud/map 만 쓰고 asset-map 모듈은 core/app/cloud/map 창구로만 읽는다',
  cloudExposure: '클라우드 자원의 외부 공개 판정(03-flows 42 · 리뷰 R-271). core/app/cloud/exposure 만 쓰고 lifecycle 모듈 · 정기 점검은 core/app/asset/public 창구로만 읽는다',
  publicCandidate: '클라우드 밖 서버의 외부 공개 후보(03-flows 42 · 리뷰 R-271). 도메인 확인(core/app/domain-check)이 올리고 core/app/asset/public 만 읽고 쓴다 — 확인 · 아님은 lifecycle 이 그 창구를 자기 트랜잭션에서 부른다',
  cloudBackup: '클라우드 자원의 마지막 백업(03-flows 40 · 리뷰 R-291). core/app/cloud 만 쓰고 lifecycle 모듈은 읽기 창구(cloudBackupOfAsset)로만 읽는다',
  cloudBill: '클라우드 계정별 달 금액(03-flows 38 · 13-342 · 리뷰 R-288). core/app/cloud 만 쓰고 cost 모듈은 읽기 창구(cloudBillsOf)로만 읽는다',
  cloudAccount: '클라우드 계정 목록 · 별칭(리뷰 R-288). core/app/cloud 만 쓰고 계약의 연동 계정 선택 칸이 읽는다',
  cloudCredential: 'AWS 밖 설치처의 읽기 전용 접근 키 암호문(13-342 ③ · 리뷰 R-288). core/app/cloud/credential 만 읽고 쓴다',
  slackConnection: 'Slack 발송 채널 연결 — 봇 토큰 암호문과 채널(02-data-model, 13-389 · 리뷰 R-326). core/app/notify 만 읽고 쓴다',
  appSetting: '앱 설정(자산번호 양식 등). core/app 만 읽고 쓴다',
  passkey: '패스키(Better Auth 패스키 플러그인, 13-348 · 리뷰 R-292). 라이브러리가 만들고, 해제 때 core/app/access/multi-device 가 지운다',
  deviceKey: '등록 기기(13-348 · 리뷰 R-292). 로그인 훅 · 등록 검증 · 해제가 core/app/access/multi-device 로만 쓴다',
  deviceCode: '기기 등록 코드(13-348 · 리뷰 R-292). 발급 · 사용 모두 core/app/access/multi-device 만',
}

/**
 * **어느 모듈이든 직접 읽어도 되는 공용 표.** 지금은 없다 — `user` 를 여기 두지 않고 core 창구로
 * 돌렸다(2026-11-09). 여기 한 줄을 넣으려면 왜 창구로 안 되는지 쓸 수 있어야 한다.
 */
const SHARED_TABLE: Record<string, string> = {}

/**
 * 표에 닿는 수신자. `prisma` 는 트랜잭션 밖, `tx` 는 `$transaction` 의 콜백 인자다.
 *
 * 처음에는 `prisma.<표>.` 만 봤다. 절대 규칙 6 이 쓰기를 트랜잭션 안에 두게 하므로 쓰기는 대부분
 * `tx.` 로 가고, **표 접근의 36%가 판정 밖**이었다 — 층 1 에 `prisma.fxRate` 를 심으면 빨강,
 * 같은 것을 `tx.fxRate` 로 쓰면 초록이었다(리뷰 01 R-13). 이름이 `tx` 가 아닌 클라이언트는 여전히
 * 보지 못하므로, 아래에서 모듈의 트랜잭션 클라이언트 이름이 전부 `tx` 인지도 함께 본다.
 */
const RECEIVERS = ['prisma', 'tx']

/**
 * 모듈이 남의 표를 직접 읽어도 되는 예외. **자리마다 한 줄, 이유와 함께 적는다.**
 * 자리는 `파일#함수`, 접근은 `수신자.표.메서드` 다. 같은 모듈·같은 표라도 다른 자리는 따로 적는다 —
 * 모듈과 표로만 적으면 그 표로 가는 두 번째 접근이 같은 줄에 묻혀 들어온다.
 *
 * **지금의 넷은 리뷰 01 R-13 의 결정 (가)다**(2026-11-12). 넷 다 읽기 한 번(`count`)이고,
 * 사람이 읽을 메시지를 만들려고 있다. 위층의 표를 읽는 둘은 `reads.ts` 로 돌릴 수 없다 — 아래층이
 * 위층을 부르는 창구를 만드는 것 자체가 층 위반이다. 그런 자리는 공통 창구(`core/app`)로 옮길 수 있다 —
 * 처음 다섯 가운데 `classification#deleteClass` 의 `tx.asset.count` 는 `core/app/asset/by-class.ts` 로
 * 옮겨 뺐다(01-structure R-24, 2026-11-19). 다섯 번째를 여기에 더하지 않는다(아래 상한).
 */
type DirectOk = { at: string; access: string; why: string }
const DIRECT_OK: DirectOk[] = [
  {
    at: 'modules/directory/service.ts#deleteJobRole', access: 'tx.asset.count',
    why: '층 0 → 1(위). 직무를 지우기 전에 그 직무의 등급을 물려받은 자산 수를 센다. asset.inheritedFrom 에는 외래키가 없다 — 이 count 가 유일한 방어다',
  },
  {
    at: 'modules/account/service.ts#deleteSoftware', access: 'tx.contractTarget.count',
    why: '층 1 → 2(위). 소프트웨어를 지우기 전에 계약 대상으로 걸려 있는지 세어 메시지를 만든다. 실제로 막는 것은 외래키(contract_target_software_id_fkey, Restrict)다',
  },
  {
    at: 'modules/account/service.ts#assertPeopleExist', access: 'tx.person.count',
    why: '층 1 → 0(아래). 공용계정 명단의 사람이 실제로 있는지 같은 트랜잭션에서 센다. 외래키 위반은 "다른 자료가 이 값을 참조하고 있어…" 로 나가 뜻이 반대가 된다. reads 로 돌릴 수 있으나 (가)에서 예외로 적었다',
  },
  {
    at: 'modules/cost/service.ts#deleteContract', access: 'tx.attachment.count',
    why: '층 2 → 1(아래). 계약을 지우기 전에 붙은 첨부 수를 세어 메시지를 만든다. 실제로 막는 것은 외래키(attachment_contract_id_fkey)다. reads 로 돌릴 수 있으나 (가)에서 예외로 적었다',
  },
]
/** 예외의 상한. **늘리지 않는다** — 줄어들면 이 수도 함께 줄인다(R-24 로 5 → 4). 다섯 번째는 reads.ts · core/app 으로 돌리거나 사람에게 묻는다(R-13). */
const DIRECT_OK_MAX = 4

/** 그 위치를 감싼 최상위 함수의 이름. 모듈의 service·reads 는 함수 선언으로 쓴다. */
function fnAt(src: string, index: number): string {
  let name = '(함수 밖)'
  for (const m of src.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/gm)) {
    if (m.index! > index) break
    name = m[1]!
  }
  return name
}

/** 스키마 원본(.prisma)의 모델을 delegate 이름(camelCase)으로. 생성물을 보지 않는다(07-pitfalls 43). */
function schemaDelegates(): string[] {
  const dir = join(ROOT, 'prisma/schema')
  const out: string[] = []
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.prisma')) continue
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/^model\s+(\w+)\s*\{/gm)) {
      out.push(m[1]![0]!.toLowerCase() + m[1]!.slice(1))
    }
  }
  return out
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)) out.push(p)
  }
  return out
}

// import 와 동적 import 를 함께 잡는다. 완벽한 파서는 아니지만 이 규칙에는 충분하다.
function importsOf(file: string): string[] {
  const src = readFileSync(file, 'utf8')
  const out: string[] = []
  const pat = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g
  let m: RegExpExecArray | null
  while ((m = pat.exec(src))) out.push(m[1])
  return out
}

const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')
const moduleOf = (f: string) => /^modules\/([^/]+)\//.exec(rel(f))?.[1] ?? null

describe('의존 규칙', () => {
  it('모든 모듈이 slot.ts 에 층을 적어 두고, 그 값이 정본과 같다', () => {
    // 층이 적히지 않은 모듈은 아래 검사에서 조용히 건너뛰어진다. 그 침묵을 막는다.
    const bad: string[] = []
    for (const name of readdirSync(join(ROOT, 'modules'))) {
      if (!statSync(join(ROOT, 'modules', name)).isDirectory()) continue
      if (!(name in SLOT_LAYER)) { bad.push(`${name}: slot.ts 에 층이 없다`); continue }
      if (!(name in LAYER)) { bad.push(`${name}: CLAUDE.md 의 모듈 층 목록에 없다`); continue }
      if (SLOT_LAYER[name] !== LAYER[name]) {
        bad.push(`${name}: slot.ts 는 층 ${SLOT_LAYER[name]}, CLAUDE.md 는 층 ${LAYER[name]}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('모듈은 자기보다 낮은 층만 참조한다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      if (!self || !(self in LAYER)) continue
      for (const spec of importsOf(f)) {
        const dep = /^@\/modules\/([^/]+)/.exec(spec)?.[1]
        if (!dep || dep === self) continue
        if (!(dep in LAYER)) { bad.push(`${rel(f)} → 층이 선언되지 않은 모듈 ${dep}`); continue }
        if (LAYER[dep] >= LAYER[self]) {
          bad.push(`${rel(f)} (층 ${LAYER[self]}) → ${dep} (층 ${LAYER[dep]})`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  /**
   * 모듈이 바깥에 여는 문은 둘뿐이다.
   * `reads` 는 서버 데이터, `ui` 는 다른 모듈 화면에 끼울 UI 조각이다.
   * 둘 다 층 방향을 지킨다 — 위 검사가 층을 따로 본다.
   */
  it('모듈 간 호출은 reads 와 ui 만 거친다', () => {
    const DOORS = ['reads', 'ui']
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      for (const spec of importsOf(f)) {
        const m = /^@\/modules\/([^/]+)\/(.+)$/.exec(spec)
        if (!m || m[1] === self) continue
        if (!DOORS.includes(m[2])) bad.push(`${rel(f)} → ${spec} (reads·ui 가 아님)`)
      }
    }
    expect(bad).toEqual([])
  })

  it('core 는 모듈을 import 하지 않는다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'core'))) {
      if (f.endsWith('slots.ts')) continue // 등록 지점만 예외
      for (const spec of importsOf(f)) {
        if (spec.startsWith('@/modules')) bad.push(`${rel(f)} → ${spec}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('core/domain 은 외부 라이브러리를 import 하지 않는다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'core/domain'))) {
      for (const spec of importsOf(f)) {
        const inside = spec.startsWith('.') || spec.startsWith('@/core/domain')
        if (!inside) bad.push(`${rel(f)} → ${spec}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('relation 을 include 해 층을 건너뛰지 않는다', () => {
    // 높은 층 테이블을 include 로 읽는 것은 import 없이 층 규칙을 어기는 길이다.
    // 같은 층과 더 높은 층만 막는다 — 낮은 층을 조인해 읽는 것은 성능 때문에 둔다.
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      if (!self || !(self in LAYER)) continue
      const src = readFileSync(f, 'utf8')
      for (const [field, owner] of Object.entries(CROSS_RELATION)) {
        if (owner === self || !(owner in LAYER)) continue
        if (LAYER[owner] < LAYER[self]) continue
        // include / select 의 키로 쓰였는지 본다.
        if (new RegExp(`[{,]\\s*${field}\\s*:`).test(src)) {
          bad.push(`${rel(f)} (층 ${LAYER[self]}) → include ${field} = ${owner} (층 ${LAYER[owner]})`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('화면과 api 는 Prisma 를 직접 쓰지 않는다', () => {
    const bad: string[] = []
    for (const dir of ['app', 'modules']) {
      for (const f of walk(join(ROOT, dir))) {
        if (/\/(service|reads)\.ts$/.test(f)) continue
        for (const spec of importsOf(f)) {
          if (spec === '@prisma/client' || spec.includes('core/infra')) {
            bad.push(`${rel(f)} → ${spec}`)
          }
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('스키마의 모든 모델에 주인이 적혀 있다 — 모듈·core·공용 중 한 곳', () => {
    // 주인이 없는 표는 아래 검사에서 판정할 수 없다. 그 침묵을 막는다(R-12, 위 slot.ts 검사와 같은 방식).
    const models = schemaDelegates()
    expect(models.length, '.prisma 에서 모델을 못 읽었다').toBeGreaterThan(30)
    const lists = { TABLE_OWNER, CORE_TABLE, SHARED_TABLE }
    const bad: string[] = []
    for (const m of models) {
      const where = Object.entries(lists).filter(([, l]) => m in l).map(([n]) => n)
      if (where.length === 0) bad.push(`${m}: 주인이 없다 — TABLE_OWNER·CORE_TABLE·SHARED_TABLE 중 한 곳에 적는다`)
      if (where.length > 1) bad.push(`${m}: ${where.join('·')} 에 겹쳐 적혀 있다`)
    }
    for (const [name, l] of Object.entries(lists)) {
      for (const t of Object.keys(l)) if (!models.includes(t)) bad.push(`${name}.${t}: 스키마에 없는 표다 — 목록에서 지운다`)
    }
    for (const [t, why] of Object.entries({ ...CORE_TABLE, ...SHARED_TABLE })) if (!why.trim()) bad.push(`${t}: 이유가 없다`)
    for (const [t, owner] of Object.entries(TABLE_OWNER)) if (!(owner in LAYER)) bad.push(`${t}: 주인 ${owner} 는 모듈이 아니다`)
    expect(bad).toEqual([])
  })

  it('모듈은 남의 표를 직접 만지지 않는다 — prisma 든 트랜잭션(tx)이든. reads.ts 를 거친다', () => {
    const bad: string[] = []
    const hits = new Map<DirectOk, number>()
    const seen: Record<string, number> = {}
    const access = new RegExp(`\\b(${RECEIVERS.join('|')})\\.(\\w+)\\s*\\.\\s*(\\w+)`, 'g')
    for (const f of walk(join(ROOT, 'modules'))) {
      if (!f.endsWith('.ts') || f.includes('/tests/') || f.endsWith('.test.ts')) continue
      const self = relative(join(ROOT, 'modules'), f).split('/')[0]!
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(access)) {
        const [, recv, table, op] = m as unknown as [string, string, string, string]
        seen[recv] = (seen[recv] ?? 0) + 1
        if (table in SHARED_TABLE || TABLE_OWNER[table] === self) continue
        const place = `${rel(f)}#${fnAt(src, m.index!)}`
        const what = `${recv}.${table}.${op}`
        const ok = DIRECT_OK.find((d) => d.at === place && d.access === what)
        if (ok) { hits.set(ok, (hits.get(ok) ?? 0) + 1); continue }
        if (table in CORE_TABLE) bad.push(`${place} (모듈 ${self}) → ${what} = core 소유 — ${CORE_TABLE[table]}`)
        else if (TABLE_OWNER[table]) bad.push(`${place} (모듈 ${self}) → ${what} = ${TABLE_OWNER[table]} 소유`)
        else bad.push(`${place} (모듈 ${self}) → ${what} = 주인을 모르는 표 — 판정할 수 없다`)
      }
    }
    // 가드가 빈 것을 보고 있지 않다 — 두 수신자 모두 실제로 세었다. `tx.` 를 못 읽으면 예전처럼 초록이 된다.
    expect(seen.prisma ?? 0, 'prisma.<표>. 를 거의 못 찾았다 — 정규식이 틀렸다').toBeGreaterThan(50)
    expect(seen.tx ?? 0, 'tx.<표>. 를 거의 못 찾았다 — 정규식이 틀렸다').toBeGreaterThan(100)
    expect([...new Set(bad)], '남의 표를 직접 만진다').toEqual([])
    // 예외가 조용히 굳거나 넓어지지 않게 — 쓰지 않는 줄, 두 자리를 덮는 줄, 이유 없는 줄, 상한을 넘는 줄
    expect(DIRECT_OK.filter((d) => !hits.has(d)).map((d) => `${d.at} → ${d.access}`), '쓰지 않는 DIRECT_OK 항목을 지운다').toEqual([])
    expect(DIRECT_OK.filter((d) => (hits.get(d) ?? 0) > 1).map((d) => `${d.at} → ${d.access}`), '예외 한 줄이 두 자리를 덮는다').toEqual([])
    expect(DIRECT_OK.filter((d) => d.why.trim().length < 10).map((d) => d.at), '이유가 없는 예외').toEqual([])
    expect(DIRECT_OK.length, '예외를 늘리지 않는다 — reads.ts 로 돌리거나 사람에게 묻는다(R-13)').toBeLessThanOrEqual(DIRECT_OK_MAX)
  })

  it('모듈의 트랜잭션 클라이언트는 이름이 tx 다 — 다른 이름은 위 검사가 보지 못한다', () => {
    // 위 검사는 수신자 이름으로 표 접근을 찾는다. `$transaction(async (t) => t.asset…)` 처럼 이름을
    // 바꾸면 그 접근은 판정 밖으로 나간다. 이름을 고정해 그 길을 막는다(R-13).
    const bad: string[] = []
    let callbacks = 0
    for (const f of walk(join(ROOT, 'modules'))) {
      if (!f.endsWith('.ts') || f.includes('/tests/') || f.endsWith('.test.ts')) continue
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/\$transaction\(\s*(?:async\s*)?\(?\s*([\w{}\s,:]*?)\s*\)?\s*=>/g)) {
        callbacks += 1
        if (m[1] !== 'tx') bad.push(`${rel(f)}#${fnAt(src, m.index!)}: $transaction 의 콜백 인자가 "${m[1]}" 다`)
      }
      // 배열로 넘기는 $transaction([...]) 은 콜백이 없다 — 표 접근은 prisma.<표> 로 적히므로 위 검사가 본다.
      for (const m of src.matchAll(/\b(\w+)\s*:\s*(?:Prisma\.)?TransactionClient\b/g)) {
        if (m[1] !== 'tx') bad.push(`${rel(f)}#${fnAt(src, m.index!)}: TransactionClient 를 "${m[1]}" 로 받는다`)
      }
    }
    expect(callbacks, '$transaction 콜백을 못 찾았다 — 정규식이 틀렸다').toBeGreaterThan(40)
    expect(bad).toEqual([])
  })

  it('메뉴 order 가 겹치지 않고 번호대 규정 안에 있다', () => {
    // 규정이 없던 동안 `14` 가 둘 겹쳤고, 모듈 등록 순서로 갈려 초록인 채 지나갔다 —
    // `modules/index.ts` 한 줄만 옮겨도 메뉴가 바뀌는 상태였다(07-pitfalls 48).
    const seen = new Map<number, string>()
    const dup: string[] = []
    for (const n of allNavs()) {
      const prev = seen.get(n.order)
      if (prev !== undefined) dup.push(`order ${n.order}: ${prev} 와 ${n.label}`)
      else seen.set(n.order, n.label)
    }
    expect(dup, '같은 order 를 두 메뉴가 쓴다').toEqual([])
  })

  it('탭의 group 은 실제로 있는 상위 메뉴를 가리킨다', () => {
    const hrefs = new Set(allNavs().filter((n) => !n.group).map((n) => n.href))
    const bad = allNavs()
      .filter((n) => n.group && !hrefs.has(n.group))
      .map((n) => `${n.label} → group '${n.group}' 인 메뉴가 없다`)
    expect(bad, '탭이 없는 묶음을 가리킨다').toEqual([])
  })
})

/**
 * 사이드바 묶음 — rulebook 04-ui "메뉴 번호대" 표의 "사이드바 묶음" 칸이 정본이고, core 가 번호로 묶는다
 * (`core/slots.ts` 의 `NAV_SECTIONS`). 모듈의 `slot.ts` 는 묶음을 고르지 않는다 — `NavItem` 에 칸이 없어
 * 적으면 타입 검사가 막는다(04-usage-feedback 3 · 5).
 */
describe('계정 쓰기는 account 한 곳이다 (03-flows 10 "여러 건을 한 번에")', () => {
  /**
   * 소프트웨어 상세(`cost`)가 계정 표를 따로 그리는 동안 해제는 계정 관리에만 있었다(07-pitfalls 73).
   * 할당·해제도 같다 — **account 의 api 를 부르는 화면 조각은 account 에만 둔다.** 다른 모듈은 `ui.ts` 로
   * 그 조각을 가져다 놓는다. 위 "reads 와 ui 만 거친다" 는 import 만 보므로, 주소를 글자로 적어
   * fetch 하는 길은 여기서 막는다.
   */
  const ACCOUNT_API = /['"`]\/api\/account\//

  it('account 밖의 코드는 /api/account/ 를 부르지 않는다', () => {
    const files = ['modules', 'app', 'core'].flatMap((d) => walk(join(ROOT, d)))
    expect(files.length, '읽은 파일이 없다 — 경로를 확인').toBeGreaterThan(50)
    const bad = files
      .filter((f) => moduleOf(f) !== 'account')
      .filter((f) => ACCOUNT_API.test(readFileSync(f, 'utf8')))
      .map(rel)
    expect(bad).toEqual([])
  })

  it('할당 묶음 둘은 같은 요청(sendAssign)을 쓴다 — 요청 모양을 두 곳에 적지 않는다', () => {
    const pages = join(ROOT, 'modules/account/pages')
    for (const name of ['assign-block.tsx', 'assign-to-person.tsx']) {
      const src = readFileSync(join(pages, name), 'utf8')
      expect(src, `${name} 가 sendAssign 을 쓰지 않는다`).toMatch(/\bsendAssign\(/)
      expect(ACCOUNT_API.test(src), `${name} 가 주소를 직접 적었다`).toBe(false)
    }
  })
})

describe('사이드바 묶음은 04-ui 의 번호대 표대로 core 가 번호로 정한다', () => {
  /**
   * `section` — 묶음 머리. `null` 은 머리 없이 맨 위에 놓는 묶음(표의 "(머리 없음 — 맨 위)"),
   * `undefined` 는 사이드바에 오르지 않는 번호대(표의 "—", 100 이상의 프로필 메뉴).
   */
  type Band = { text: string; from: number; to: number; section: string | null | undefined; group: string | null }
  const HEADLESS = /^\(머리 없음/

  function bands(): Band[] {
    const lines = readDoc('docs/rulebook/04-ui.md').split('\n')
    const at = lines.findIndex((l) => l.trim() === '## 메뉴 번호대')
    if (at < 0) throw new Error('04-ui 에서 "## 메뉴 번호대" 를 찾지 못했다')
    const table: string[][] = []
    for (let i = at + 1; i < lines.length && !lines[i]!.startsWith('#'); i++) {
      if (lines[i]!.startsWith('|')) table.push(lines[i]!.split('|').slice(1, -1).map((c) => c.trim()))
      else if (table.length > 0) break
    }
    const header = ['번호대', '무엇', '지금 쓰는 것', '사이드바 묶음', '묶음 메뉴']
    if ((table[0] ?? []).join('|') !== header.join('|')) {
      throw new Error(`번호대 표의 머리 행이 바뀌었다(${(table[0] ?? []).join(' | ')}) — 이 가드의 칸 번호를 함께 고친다`)
    }
    return table.slice(2).map(([band, , , cell, groupCell]) => {
      const m = /^(\d+)(?:~(\d+)?)?$/.exec(band ?? '')
      if (!m) throw new Error(`번호대를 읽지 못했다: "${band}" — "10~19" · "0" · 끝이 없으면 "100~" 꼴로 적는다`)
      const from = Number(m[1])
      // 표의 "10~19" 는 19.x 까지 든다 — 탭은 10.1 처럼 소수를 쓴다. 다음 정수 앞까지로 읽는다.
      // "100~" 처럼 끝을 비우면 끝이 없다.
      const open = (band ?? '').endsWith('~')
      const to = open ? Infinity : Number(m[2] ?? m[1]) + 1
      const section = cell === '—' ? undefined : HEADLESS.test(cell ?? '') ? null : cell ?? ''
      // "묶음 메뉴" 칸 — 이름이 있으면 그 번호대가 사이드바 한 줄 + 탭 줄이다(리뷰 R-50). "—" 는 묶음 메뉴가 아니다
      const group = !groupCell || groupCell === '—' ? null : groupCell
      return { text: band!, from, to, section, group }
    })
  }

  const table = bands()
  const sorted = [...table].sort((a, b) => a.from - b.from)

  it('표를 읽었다 — 0 부터 끝까지 빈틈과 겹침 없이 덮고, 마지막 번호대는 프로필 메뉴다', () => {
    expect(table.length, '번호대 표가 비었다').toBeGreaterThanOrEqual(6)
    const bad: string[] = []
    if (sorted[0]!.from !== 0) bad.push(`첫 번호대가 0 이 아니다(${sorted[0]!.text})`)
    const last = sorted.at(-1)!
    if (last.to !== Infinity) bad.push(`마지막 번호대가 끝이 없지 않다(${last.text}) — 프로필 메뉴는 "100~" 로 적는다`)
    if (last.from !== PROFILE_MENU_FROM) bad.push(`프로필 메뉴의 시작이 core(${PROFILE_MENU_FROM})와 다르다(${last.text})`)
    if (last.section !== undefined) bad.push(`마지막 번호대(${last.text})의 사이드바 묶음 칸이 "—" 가 아니다`)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.from !== sorted[i - 1]!.to) bad.push(`${sorted[i - 1]!.text} 와 ${sorted[i]!.text} 사이가 비거나 겹친다`)
    }
    for (const b of sorted.slice(0, -1)) {
      if (b.section === undefined) bad.push(`${b.text}: 사이드바 묶음이 "—" 인 번호대는 마지막(프로필 메뉴)뿐이다`)
    }
    for (const b of table) if (b.section === '') bad.push(`${b.text}: 사이드바 묶음 칸이 비었다`)
    expect(bad).toEqual([])
  })

  it('core 의 NAV_SECTIONS 가 표와 같다 — 번호대마다 같은 묶음에 든다', () => {
    const bad: string[] = []
    const show = (x: string | null | undefined) => (x === undefined ? '—(프로필 메뉴)' : x ?? '(머리 없음)')
    for (const b of table) {
      // 번호대의 처음 · 가운데 · 끝(소수 포함)을 찍어 본다. 끝이 없는 번호대는 처음 · 뒤쪽 둘을 찍는다.
      const xs = b.to === Infinity ? [b.from, b.from + 10.5, b.from + 999] : [b.from, (b.from + b.to) / 2, b.to - 0.01]
      for (const x of xs) {
        const got = sectionOf(x)
        if (got !== b.section) bad.push(`order ${x}: 표(${b.text})는 "${show(b.section)}", core 는 "${show(got)}"`)
      }
    }
    const inTable = new Set(table.map((b) => b.section).filter((x): x is string | null => x !== undefined))
    const inCore = new Set<string | null>(NAV_SECTIONS.map((s) => s.label))
    for (const l of inCore) if (!inTable.has(l)) bad.push(`core 의 묶음 "${show(l)}" 이 표에 없다`)
    for (const l of inTable) if (!inCore.has(l)) bad.push(`표의 묶음 "${show(l)}" 이 core 에 없다`)
    expect(bad).toEqual([])
  })

  it('core 의 NAV_GROUPS 가 표의 "묶음 메뉴" 칸과 같다 — 번호대마다 같은 묶음 메뉴에 든다(리뷰 R-50)', () => {
    const bad: string[] = []
    expect(table.filter((b) => b.group).length, '"묶음 메뉴" 칸을 못 읽었다').toBeGreaterThanOrEqual(3)
    for (const b of table) {
      const xs = b.to === Infinity ? [b.from, b.from + 10.5] : [b.from, (b.from + b.to) / 2, b.to - 0.01]
      for (const x of xs) {
        const got = navGroupOf(x)?.label ?? null
        if (got !== b.group) bad.push(`order ${x}: 표(${b.text})는 "${b.group ?? '—'}", core 는 "${got ?? '—'}"`)
      }
    }
    const inTable = new Set(table.map((b) => b.group).filter(Boolean))
    for (const g of NAV_GROUPS) if (!inTable.has(g.label)) bad.push(`core 의 묶음 메뉴 "${g.label}" 이 표에 없다`)
    // 묶음 메뉴는 사이드바에 오르는 번호대 안에만 있다 — 프로필 메뉴(100~)를 묶지 않는다
    for (const g of NAV_GROUPS) if (g.to > PROFILE_MENU_FROM) bad.push(`묶음 메뉴 "${g.label}" 이 프로필 메뉴 번호대에 걸친다`)
    expect(bad).toEqual([])
  })

  it('사이드바에 오르는 메뉴는 모두 표의 사이드바 번호대 안에 있다', () => {
    const top = allNavs().filter((n) => !n.group)
    expect(top.length, '메뉴를 못 읽었다').toBeGreaterThan(10)
    const bad = top
      .filter((n) => n.order < PROFILE_MENU_FROM)
      .filter((n) => !table.some((b) => b.section !== undefined && n.order >= b.from && n.order < b.to))
      .map((n) => `${n.label}(${n.order}) 가 표의 어느 사이드바 번호대에도 들지 않는다`)
    expect(bad).toEqual([])
  })

  it('100 이상의 메뉴는 사이드바에 오르지 않고 프로필 메뉴에만 든다', () => {
    const ctx = asSuper('arch-test')
    const inSide = navSections(ctx).flatMap((s) => s.items.map((i) => i.href))
    const inProfile = profileMenuOf(ctx).map((i) => i.href)
    const profile = allNavs().filter((n) => !n.group && n.order >= PROFILE_MENU_FROM)
    expect(profile.length, '프로필 메뉴가 비었다 — 일반 설정(100)이 있어야 한다').toBeGreaterThan(0)
    const bad = [
      ...profile.filter((n) => inSide.includes(n.href)).map((n) => `${n.label}(${n.order}) 가 사이드바에 올랐다`),
      ...profile.filter((n) => !inProfile.includes(n.href)).map((n) => `${n.label}(${n.order}) 가 프로필 메뉴에 없다`),
      ...inProfile.filter((h) => !profile.some((n) => n.href === h)).map((h) => `${h} 는 100 미만인데 프로필 메뉴에 있다`),
    ]
    expect(bad).toEqual([])
  })
})
