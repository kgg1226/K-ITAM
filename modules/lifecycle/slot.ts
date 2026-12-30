import { canReadAsset, canReadClassification, canRegisterAsset } from '@/core/domain/auth/policy'
import type { Slot } from '@/core/slots'
import { ko } from './locales/ko'
import { fields } from './visibility'

// 층 1 — 층 0 (classification · directory) 만 참조한다.
export const slot: Slot = {
  id: 'lifecycle',
  feature: 'asset',
  layer: 1,
  // 업무 안내의 단계(04-architecture-slots `guideSteps`, flows/core-common 49 "업무 안내" · 리뷰 R-343)
  guideSteps: [
    { task: true, id: 'asset-assign', label: ko.lcTaskStep.assetAssign, href: '/people', can: canRegisterAsset },
    { task: true, id: 'asset-return', label: ko.lcTaskStep.assetReturn, href: '/people', can: canRegisterAsset },
    { task: true, id: 'asset-register', label: ko.lcTaskStep.assetRegister, href: '/assets/new', can: canRegisterAsset },
  ],
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  // 사람들이 관리 책임자로 맡은 자산(04-architecture "모듈이 core 에 맡기는 것", 단계 U-5b). service 를 정적으로 들이지 않는다
  managedBy: async (ctx, personIds) => {
    const { listManagedAssets } = await import('./reads')
    const got = await listManagedAssets(ctx, personIds)
    return new Map([...got].map(([pid, list]) => [
      pid, list.map((a) => ({ kind: 'asset' as const, id: a.id, label: a.label, href: `/assets/${a.id}` })),
    ]))
  },
  // 오늘 할 일 — 초기화 필요(screens.md "대시보드", 단계 U-7). 대시보드는 이 모듈의 화면이지만 카드는 다른 모듈과 같은 자리에 꽂는다
  // 오늘 할 일 "초기화 필요"(조치 필요 구역, 13-376 ②) — 0건도 보인다
  today: [{ zone: 'action', order: 20, load: () => import('./pages/today-wipe') }],
  panels: [
    // 카드 줄 첫 칸 "하드웨어 자산"(03-decisions 13-102) — 비용 카드 셋(cost, 20) 앞
    { place: 'dashboard.cards', order: 10, load: () => import('./pages/card-hardware') },
    // 임직원 상세의 보유 자산(단계 U-8) — 라이선스(account, 20) 앞. 탭 "보유 자산 n"(03-decisions 13-22) — 건수는 조각과 같은 판정
    {
      place: 'person.detail', order: 10, load: () => import('./pages/person-assets'),
      tab: {
        key: 'assets', label: '보유 자산',
        count: async ({ ctx, subjectId }) => (subjectId ? (await import('./service')).countPersonAssets(ctx, subjectId) : null),
      },
    },
    // 분류 상세의 "이 분류의 자산" — 최근 10건 + 자산 목록에서 보기(03-decisions 13-45). 분류 화면(층 0)은 자리만 둔다
    { place: 'class.detail', order: 10, load: () => import('./pages/class-assets') },
    // 퇴사 정리 상자의 회수할 자산(03-decisions 13-161 · 리뷰 R-68) — 해제할 계정(cost, 15) · 맡은 것(account, 20) 앞. 임직원 화면(층 0)은 자리만 둔다
    { place: 'person.leave', order: 10, load: () => import('./pages/leave-assets') },
  ],
  // 전체 검색의 묶음(04-architecture `search`, 단계 U-10). 목록 화면과 같은 조회 권한 — 지연 로더로 service 를 부른다
  search: [{ kind: 'asset', order: 10, can: canReadAsset, load: async (ctx, q, limit) => (await import('./service')).listAssetHits(ctx, q, limit) }],
  navs: [
    { label: '대시보드', href: '/', order: 0, icon: 'dashboard' },
    { label: '자산', href: '/assets', order: 10, icon: 'asset' },
    // 자산 화면의 탭 "폐기"(03-decisions 13-10 · R-35) — 자산 · 지원 종료 · 분실 처리 · 실사 다음, CSV 가져오기 앞
    { label: '폐기', href: '/disposed', order: 10.35, group: '/assets', can: canReadAsset },
    // 설정 "설치 위치"(03-flows 26 · 13-316 · 리뷰 R-268) — 분류 · 속성 정의 다음. 목록 관리는 `classification` 수정
    { label: '설치 위치', href: '/settings/locations', order: 92, icon: 'class', can: canReadClassification },
  ],
  // 정기 점검 "재해 복구 테스트" 완료 때 남길 건수 · 대상(04-architecture `checkCounts` · `checkTargets`, 03-flows 26 · 13-302 · 리뷰 R-256).
  // 기능 `recovery-plan` 이 꺼지면 core 가 줄째 그리지 않는다(업무 정의 `feature`)
  // 공개 서버 점검(03-flows 26 · 42, 13-319 ④ · 리뷰 R-271)도 같다 — 판정은 core 의 창구(core/app/asset/public), 기능 `public-servers`
  checkCounts: {
    DR_TEST: async () => (await import('./hooks')).drTestCounts,
    PUBLIC_SERVER_REVIEW: async () => (await import('./hooks')).publicServerCounts,
    // 설치 위치 현행화(03-flows 26 · 13-316 · 리뷰 R-268) — 위치별 대수. 기능 `location-review`
    INSTALL_LOCATION_REVIEW: async () => (await import('./hooks')).installLocationCounts,
    // 비인가 무선 점검(03-flows 26 · 13-320 · 리뷰 R-272) — 무선 AP · 약한 설정 수(업무 · 외부인별). 기능 `wireless-check`
    // 업무환경 보안 점검(03-flows 26 · 13-321 · 리뷰 R-273) — 공용 기기 대수 · 공용 PC 보안 상태. 기능 `workplace-check`
    WIRELESS_REVIEW: async () => (await import('./hooks')).wirelessCounts,
    WORKPLACE_REVIEW: async () => (await import('./hooks')).workplaceCounts,
    // 인터넷 접속 통제 확인(03-flows 26 · 13-322 · 리뷰 R-274) — 대상자 · 대상 단말 · 단말 없는 대상자 수. 기능 `internet-control`
    INTERNET_CONTROL_REVIEW: async () => (await import('./hooks')).internetControlCounts,
    // 보호구역 작업 기록 검토(03-flows 26 · 13-324 · 리뷰 R-276) — 그 분기의 작업 기록 수. 기능 `site-work`
    SITE_WORK_REVIEW: async () => (await import('./hooks')).siteWorkCounts,
  },
  checkTargets: {
    // 보호구역 작업 기록 검토(13-324 · 리뷰 R-276) — 서버 · 네트워크 분류가 하나라도 있는가. 분기 작업 0건이어도 줄 · 표는 그대로
    SITE_WORK_REVIEW: async () => {
      const { countSiteWorkClasses } = await import('./service')
      return async () => (await countSiteWorkClasses()) > 0
    },
    DR_TEST: async () => {
      const { countCoreAssets } = await import('./service')
      return async () => (await countCoreAssets()) > 0
    },
    PUBLIC_SERVER_REVIEW: async () => {
      const { countPublicServers } = await import('./service')
      return async () => (await countPublicServers()) > 0
    },
    // 보안시스템 정책 검토(03-flows 26 · 13-314 · 리뷰 R-266) — 보안시스템 표시 분류의 폐기하지 않은 자산이 한 대라도 있는가. 기능 `security-systems`
    SECURITY_SYSTEM_REVIEW: async () => {
      const { countSecuritySystemAssets } = await import('./service')
      return async () => (await countSecuritySystemAssets()) > 0
    },
    // 설치 위치 현행화(13-316 · 리뷰 R-268) — 설치 위치 목록이 하나라도 있는가
    INSTALL_LOCATION_REVIEW: async () => {
      const { countInstallLocations } = await import('./service')
      return async () => (await countInstallLocations()) > 0
    },
    // 보호설비 점검(03-flows 26 · 13-317 · 리뷰 R-269) — 점검 주기를 적은 보호설비가 한 대라도 있는가. 기능 `protective-equipment`
    PROTECTIVE_EQUIPMENT_REVIEW: async () => {
      const { countProtectiveAssets } = await import('./service')
      return async () => (await countProtectiveAssets()) > 0
    },
    // 비인가 무선 점검(13-320 · 리뷰 R-272) — 무선 AP 분류가 하나라도 있는가(템플릿을 쓰지 않으면 줄이 없다). AP 0대여도 줄 · 표는 그대로
    WIRELESS_REVIEW: async () => {
      const { countWirelessClasses } = await import('./service')
      return async () => (await countWirelessClasses()) > 0
    },
    // 인터넷 접속 통제 확인(13-322 · 리뷰 R-274) — 기준이 켜졌고 대상자가 한 명이라도 있는가. 단말 0대여도 줄은 남는다
    INTERNET_CONTROL_REVIEW: async () => {
      const { countInternetControlTargets } = await import('./service')
      return async () => (await countInternetControlTargets()) > 0
    },
  },
  // 완료 창에 미리 채울 대상 자산 줄(04-architecture `checkItems`, 13-314 · 리뷰 R-266)
  checkItems: {
    SECURITY_SYSTEM_REVIEW: async () => (await import('./hooks')).securitySystemItems,
    // 이번 분기에 점검 주기가 돌아온 보호설비(13-317 · 리뷰 R-269)
    PROTECTIVE_EQUIPMENT_REVIEW: async () => (await import('./hooks')).protectiveItems,
    // 인터넷 통제 대상 단말(13-322 · 리뷰 R-274)
    INTERNET_CONTROL_REVIEW: async () => (await import('./hooks')).internetControlItems,
  },
  // 완료 창에 펼칠 사람 줄(04-architecture `checkPeople`, 13-358) — 배정된 PC 가 없는 인터넷 통제 대상자
  checkPeople: {
    INTERNET_CONTROL_REVIEW: async () => (await import('./hooks')).internetControlPeople,
  },
  // 정기 점검 완료와 같은 트랜잭션에서 잇는 일(04-architecture `checkDone`) — 보호설비의 마지막 점검일 갱신(13-317 ②)
  checkDone: {
    PROTECTIVE_EQUIPMENT_REVIEW: async () => (await import('./hooks')).protectiveDone,
  },
  jobs: [
    {
      // 받는 사람이 퇴사하면 자산의 관리 책임 이관 대기를 거둔다(03-flows 21, 단계 U-8b)
      name: 'asset-manager-pending',
      cron: '*/10 * * * *',
      run: async () => (await import('./service')).runAssetManagerPendingCleanup(),
    },
    {
      // 48시간마다(03-flows 6). 매일 09:00 에 깨어나 이틀에 한 번만 알림을 만든다 —
      // cron 으로는 달을 넘는 48시간 간격을 적을 수 없다(05-operations).
      name: 'wipe-required-remind',
      cron: '0 9 * * *',
      run: async () => (await import('./service')).runWipeRequiredReminder(),
    },
    {
      // asset_event 3년(05-operations "보관 기간 정리 작업").
      name: 'asset-event-cleanup',
      purge: true,
      cron: '0 2 * * *',
      run: async () => (await import('./service')).runAssetEventCleanup(),
    },
  ],
}
