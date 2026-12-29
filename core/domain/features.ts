// 기능 켜고 끄기(03-flows 37, 03-decisions 13-339 · 13-341 · 리뷰 R-287) — 기능 목록 · 묶음 · 주소 꼴의 **한 곳**.
//
// - 묶음 셋: 기본(끌 수 없음) · 운영(처음 설치 때 켬) · 보안과 심사(처음 설치 때 끔). 구성은 13-339 ② 그대로.
// - 저장하는 것은 "켠 기능 중 끌 수 있는 것" 의 목록(02-data-model `app_setting.featuresOn`). 기본 묶음은 적지 않는다.
// - 주소 꼴(`paths`)은 요청 입구(proxy)가 꺼진 기능의 화면 · api 를 404 로 돌리는 데 쓴다. 메뉴 · 조각 · 예약 작업은
//   모듈 등록(`slot.feature`)으로 거른다.
// - 기능 이름 · 설명(화면 글)은 core/locales 에 있다. 여기는 열쇠와 규칙만.
//
// 보안과 심사 기능은 증적 일감(R-244 부터)이 각 개발 PR 에서 여기에 한 줄씩 더한다(13-339 ③).

export const FEATURE_GROUPS = ['BASIC', 'OPS', 'AUDIT'] as const
export type FeatureGroup = (typeof FEATURE_GROUPS)[number]

type Def = {
  readonly id: string
  readonly group: FeatureGroup
  /** 이 기능이 쓰는 다른 기능 — 그 기능이 켜져 있는 동안 이 기능이 쓰는 기능은 끌 수 없다(03-flows 37 "의존") */
  readonly uses: readonly string[]
  /** 이 기능에만 속한 화면 · api 주소 꼴. 화면은 `/{locale}` 뒤의 경로로 적는다. 기본 묶음은 비운다(끌 수 없음) */
  readonly pages: readonly RegExp[]
  readonly apis: readonly RegExp[]
  /** 운영 묶음이지만 처음 설치 때 끈다 — 연결 정보를 넣은 설치처만 쓰는 기능(13-349 ⑦) */
  readonly installOff?: true
}

const under = (p: string) => new RegExp(`^${p}(?:/|$)`)

export const FEATURES = [
  // 기본 — 끌 수 없다(13-339 ②)
  { id: 'asset', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'csv-upload', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'classification', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'people', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'software', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'account', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'cost', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'contract', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'renewal', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'access', group: 'BASIC', uses: [], pages: [], apis: [] },
  { id: 'incident', group: 'BASIC', uses: [], pages: [], apis: [] },
  // 운영 — 처음 설치 때 켠다
  // 월간 내보내기: 화면(/exports)은 즉시 내보내기와 함께 쓰므로 막지 않는다. 월간 묶음 목록 · 수동 생성(/api/exports) · 묶음 내려받기(/api/exports/{id})
  // · 기간 다운로드(/api/exports/range — 13-390 ② · 리뷰 R-331)만
  { id: 'monthly-export', group: 'OPS', uses: [], pages: [], apis: [/^\/api\/exports$/, /^\/api\/exports\/[0-9a-f-]{36}$/, /^\/api\/exports\/range$/] },
  { id: 'inventory-audit', group: 'OPS', uses: [], pages: [under('/audit')], apis: [under('/api/audit')] },
  { id: 'eol', group: 'OPS', uses: [], pages: [under('/eol')], apis: [under('/api/eol')] },
  { id: 'network-map', group: 'OPS', uses: [], pages: [under('/network-map')], apis: [under('/api/network-map')] },
  { id: 'feedback', group: 'OPS', uses: [], pages: [under('/feedback')], apis: [under('/api/feedback')] },
  // 업무 도구 시트 자동 반영(13-349 · 리뷰 R-293) — 운영 묶음, 연결 정보를 넣은 설치처만 쓰므로 처음 설치 때 끈다(⑦). 화면 주소는 따로 없고 api 둘
  { id: 'seat-sync', group: 'OPS', uses: [], pages: [], apis: [/^\/api\/account\/seat-sync(?:\/|$)/], installOff: true },
  // 임직원 자동 반영(13-357 · 리뷰 R-300) — 운영 묶음, 시트 자동 반영의 연결 정보를 쓰므로 그 위에 선다. 처음 설치 때 끈다(⑤).
  // 화면 주소는 따로 없다 — 임직원 목록 "확인 필요" 값 · 태그 · 외부 연동 줄 덧붙임은 service 가 기능을 보고 거른다. api 는 대상 아님 · 복원 · 미리보기
  { id: 'people-sync', group: 'OPS', uses: ['seat-sync'], pages: [], apis: [/^\/api\/directory\/people-sync(?:\/|$)/], installOff: true },
  // 원장에 없는 업무 도구 찾기(13-359 · 리뷰 R-301) — 운영 묶음, 시트 자동 반영의 Microsoft 연결 정보를 쓰므로 그 위에 선다. 처음 설치 때 끈다.
  // 화면 주소는 따로 없다 — 소프트웨어 목록 구획 · 정기 점검 줄 링크는 등록(`slot.feature`) · service 가 거른다. api 는 판정 셋
  { id: 'unlisted-apps', group: 'OPS', uses: ['seat-sync'], pages: [], apis: [/^\/api\/account\/unlisted-apps(?:\/|$)/], installOff: true },
  // 클라우드 네트워크 구성도(13-350 · 리뷰 R-294) — 운영 묶음, AWS 읽기 연결을 넣은 설치처만 쓰므로 처음 설치 때 끈다(⑧). 구성도 화면의 탭이라
  // 주소가 따로 없다 — 탭 · 수집 작업을 등록(`slot.feature`)으로 거른다. 구성도 화면을 쓴다
  { id: 'cloud-map', group: 'OPS', uses: ['network-map'], pages: [], apis: [], installOff: true },
  // 보안과 심사 — 처음 설치 때 끈다(13-339 ③). 화면 · api 주소가 따로 없다 — 예약 작업 · 외부 연동 줄 · 정기 점검 덧붙임을 등록(`slot.feature`)으로 거른다
  { id: 'training-sync', group: 'AUDIT', uses: [], pages: [], apis: [] },
  // 주요 직무자(13-301 · 리뷰 R-255) — 임직원 목록 보안 등급 칸 · 연 1회 재검토 줄 · 명단 내려받기
  { id: 'key-roles', group: 'AUDIT', uses: [], pages: [], apis: [/^\/api\/directory\/key-roles$/] },
  // 핵심 자산 복구 계획(13-302 · 리뷰 R-256) — 자산 상세 복구 계획 구획 · 목록 선택 칸 · 즉시 내보내기 · 연 1회 재해 복구 테스트 줄
  { id: 'public-servers', group: 'AUDIT', uses: [], pages: [], apis: [/^\/api\/lifecycle\/assets\/[^/]+\/public-candidate$/] },
  { id: 'recovery-plan', group: 'AUDIT', uses: [], pages: [], apis: [/^\/api\/lifecycle\/assets\/[^/]+\/recovery(\/tests)?$/] },
  // 보안시스템(13-314 · 리뷰 R-266) — 분류 화면 "보안시스템" 체크 · 분기 정책 검토 줄. 주소가 따로 없다
  { id: 'security-systems', group: 'AUDIT', uses: [], pages: [], apis: [] },
  // 설치 위치 현행화(13-316 · 리뷰 R-268) — 정기 점검 연 1회 줄만. 설치 위치 목록 · 필터는 기본(13-339 · focus-survey)
  { id: 'location-review', group: 'AUDIT', uses: [], pages: [], apis: [] },
  // 보호설비(13-317 · 리뷰 R-269) — 분기 보호설비 점검 줄 · 자산 상세 "n일 지남" 태그. 기본 속성 템플릿 "보호설비" 는 늘 있다. 주소가 따로 없다
  { id: 'protective-equipment', group: 'AUDIT', uses: [], pages: [], apis: [] },
  // 직무 분리 보완 검토(13-318 · 리뷰 R-270) — 반기 정기 점검 줄만. 주소가 따로 없다
  { id: 'segregation-review', group: 'AUDIT', uses: [], pages: [], apis: [] },
  // 무선 AP 약한 설정 · 비인가 무선 점검(13-320 · 리뷰 R-272) — 목록 · 상세 "약한 설정" 태그 · 표시 칸 값 · 반기 점검 줄. 기본 속성 템플릿 "무선 AP" 는 늘 있다. 주소가 따로 없다
  { id: 'wireless-check', group: 'AUDIT', uses: [], pages: [], apis: [] },
  // 업무환경 보안 점검(13-321 ② · 리뷰 R-273) — 분기 점검 줄만. 공용 배정 · 목록 · 비용은 원장을 바로잡는 일이라 기능 밖이다. 주소가 따로 없다
  { id: 'workplace-check', group: 'AUDIT', uses: [], pages: [], apis: [] },
  // 인터넷 접속 통제(13-322 · 리뷰 R-274) — 접속 보안 탭 대상 기준 구획 · 목록 · 상세 "인터넷 통제" 태그 · 표시 칸 값 · 분기 점검 줄. 대상 기준이 모두 꺼지면 기능이 꺼진 것과 같다. 주소가 따로 없다
  { id: 'internet-control', group: 'AUDIT', uses: [], pages: [], apis: [] },
  // 외부 계약 보안 조항(13-323 · 리뷰 R-275) — 계약 상세 · 목록 "보안 조항" · 기록 · 문서 내려받기 · 연 1회 외부자 보안 이행 점검 줄
  { id: 'vendor-security', group: 'AUDIT', uses: [], pages: [], apis: [/^\/api\/cost\/contracts\/[^/]+\/security(?:\/|$)/] },
  // 서버 · 네트워크 작업 기록(13-324 · 리뷰 R-276) — 자산 상세 ⋯ · 목록 일괄 "작업 기록" · 이력 줄 · 분기 보호구역 작업 기록 검토 줄
  { id: 'site-work', group: 'AUDIT', uses: [], pages: [], apis: [/^\/api\/lifecycle\/site-work$/] },
  // 보안 위반 조치(13-325 · 리뷰 R-277) — 자산 화면 "조치 필요" 탭 · 조치 기록 · 오늘 할 일 원 · 수집 작업 · 반기 보안 위반 조치 검토 줄
  { id: 'violation-action', group: 'AUDIT', uses: [], pages: [under('/violations')], apis: [under('/api/loss/violations')] },
  // 사고 대응 모의훈련(13-343 · 리뷰 R-289) — 신고 화면 "훈련" 체크 · 보안 사고 "훈련 신고" · 판정 대기 표의 훈련 행 · 연 1회 사고 대응 모의훈련 줄.
  // 신고 화면 주소는 실제 신고와 같아 화면 꼴은 두지 않는다(코드가 체크 · 버튼을 거른다)
  { id: 'incident-drill', group: 'AUDIT', uses: [], pages: [], apis: [under('/api/loss/drills')] },
  // 위험 평가 자료(13-327 · 리뷰 R-279) — 즉시 내보내기 대상 줄 하나. 주소가 따로 없다(내보내기 api 가 대상마다 거른다)
  { id: 'risk-export', group: 'AUDIT', uses: [], pages: [], apis: [] },
] as const satisfies readonly Def[]

export type FeatureId = (typeof FEATURES)[number]['id']
export type Feature = (typeof FEATURES)[number]

const BY_ID: ReadonlyMap<string, Def> = new Map(FEATURES.map((f) => [f.id, f as Def]))

export const isFeatureId = (v: unknown): v is FeatureId => typeof v === 'string' && BY_ID.has(v)

/** 끌 수 있는가 — 기본 묶음이 아니면 */
export const isToggleable = (id: FeatureId): boolean => BY_ID.get(id)!.group !== 'BASIC'

/** 처음 설치 때 켜는 끌 수 있는 기능 — 운영 묶음에서 `installOff` 를 뺀 것(02-data-model `featuresOn` 기본값과 같다) */
export const DEFAULT_ON: readonly FeatureId[] = FEATURES.filter((f) => f.group === 'OPS' && !(f as Def).installOff).map((f) => f.id)

/** 저장값을 읽는다 — 모르는 열쇠 · 기본 묶음은 버린다. 값이 없으면(행이 아직 없음) 처음 설치 값 */
export function parseFeaturesOn(raw: unknown): ReadonlySet<FeatureId> {
  if (!Array.isArray(raw)) return new Set(DEFAULT_ON)
  return new Set(raw.filter((v): v is FeatureId => isFeatureId(v) && isToggleable(v)))
}

/** 켜져 있는가. 기본 묶음은 늘 켜짐. 켠 목록을 모르면(테스트 · 예약 작업 밖) 처음 설치 값으로 본다 */
export function isFeatureOn(on: ReadonlySet<FeatureId> | undefined, id: FeatureId): boolean {
  if (!isToggleable(id)) return true
  return (on ?? new Set(DEFAULT_ON)).has(id)
}

/** 주소가 어느 끌 수 있는 기능에 속하는가. 화면 주소는 앞의 `/{locale}` 를 떼고 본다. 어디에도 속하지 않으면 null */
export function featureOfPath(pathname: string): FeatureId | null {
  const api = pathname.startsWith('/api/')
  const rest = api ? pathname : pathname.replace(/^\/[a-z]{2}(?=\/|$)/, '')
  for (const f of FEATURES as readonly Def[]) {
    if ((api ? f.apis : f.pages).some((re) => re.test(rest))) return f.id as FeatureId
  }
  return null
}

/** 이 기능을 끄지 못하게 막는 켜진 기능들(03-flows 37 "의존") */
export function blockersOf(on: ReadonlySet<FeatureId>, id: FeatureId): FeatureId[] {
  return FEATURES.filter((f) => (f.uses as readonly string[]).includes(id) && isFeatureOn(on, f.id)).map((f) => f.id)
}

/** 끄기 · 켜기 뒤의 목록. 끌 수 없는 기능 · 다른 기능이 쓰는 기능을 끄려 하면 그 이유를 돌려준다 */
export function nextFeaturesOn(
  on: ReadonlySet<FeatureId>, id: FeatureId, want: boolean,
): { ok: true; next: FeatureId[] } | { ok: false; why: 'basic' | 'used'; by: FeatureId[] } {
  if (!isToggleable(id)) return { ok: false, why: 'basic', by: [] }
  if (!want) {
    const by = blockersOf(on, id)
    if (by.length > 0) return { ok: false, why: 'used', by }
  }
  const next = new Set(on)
  if (want) next.add(id)
  else next.delete(id)
  // 목록 순서를 기능 목록 순서로 — 저장값 · 변경 이력이 늘 같은 꼴이게
  return { ok: true, next: FEATURES.map((f) => f.id).filter((x) => next.has(x)) }
}
