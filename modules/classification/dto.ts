export type AttrType = 'text' | 'number' | 'select' | 'date' | 'boolean'

export type AttrDefDto = {
  id: string
  classId: string
  /** 낙관적 잠금용. 수정 요청에 그대로 돌려줘야 하므로 dto 에 포함한다. */
  version: number
  key: string
  label: string
  type: AttrType
  required: boolean
  options: string[] | null
  order: number
  /** 상위 분류에서 물려받은 것인지. 화면에서 수정 버튼을 가리는 데 쓴다. */
  inherited: boolean
}

export type ClassDto = {
  id: string
  /** 낙관적 잠금용. 수정 요청에 그대로 돌려줘야 하므로 dto 에 포함한다. */
  version: number
  parentId: string | null
  level: 1 | 2 | 3
  name: string
  code: string
  order: number
  /** 내용연수(년) — 이 분류에 적은 값만(물려받은 값 아님). 비었으면 null(02-data-model, 리뷰 R-99) */
  usefulLifeYears: number | null
  /** 보조저장매체 표시 — 이 분류에 켠 값만(물려받은 값 아님, 13-255) */
  removableMedia: boolean
  /** 보안시스템 표시(02-data-model, 13-314 · 리뷰 R-266) */
  securitySystem: boolean
}

/** 다음 자산번호 미리보기의 재료. 화면이 입력 중인 코드로 채워 보인다(`core/domain/asset-no-format` fillAssetNo). */
export type AssetNoPreviewDto = { format: string; nextSeq: number; year: number }

/** 트리 한 노드. children 이 비면 말단이다. */
export type ClassNodeDto = ClassDto & {
  children: ClassNodeDto[]
  /**
   * 이 분류와 **하위 분류 전체**의 자산 수 — 폐기한 자산은 뺀다(03-flows 6 "조직과 분류의 숫자", 03-decisions 13-45). 자산 목록 "전체" 는
   * 폐기를 넣으므로 그 수와 다를 수 있다(트리 아래 주석). 자산 목록은 전사 공개라 공개 범위로 거르지 않는다.
   */
  assetCount: number
  /** 이 분류에 **직접** 붙은 자산 수와 그중 폐기 수(`total` 은 폐기 포함). 분류 추가 칸의 안내가 쓴다(03-flows 20, 리뷰 R-425). */
  ownAssets: { total: number; disposed: number }
}

/** 다른 모듈이 쓰는 경로 표시용. 대 > 중 > 소. `ids` 는 같은 순서의 분류 id — 속성이 어느 단계에서 왔는지 이름을 찾을 때 쓴다. */
export type ClassPathDto = { id: string; ids: string[]; names: string[]; codes: string[] }

/**
 * 분류 하나의 내용연수(리뷰 R-99, 03-decisions 13-187). `years` 는 물려받은 값까지 적용한 것(하위가 이긴다), `own` 은 이 분류에 적은 값.
 * `topId` · `topName` 은 대분류 — 재무 하드웨어 상세가 대분류로 묶고 거른다. `path` 는 대 → 이 분류까지의 이름.
 */
export type ClassLifeDto = {
  id: string
  parentId: string | null
  level: number
  own: number | null
  years: number | null
  /** 보조저장매체 표시 — 물려받은 것까지(13-255) */
  removable: boolean
  topId: string
  topName: string
  topOrder: number
  path: string[]
}

/** 옮기면 바뀌는 속성 한 줄. */
export type MovedAttrDto = {
  key: string
  label: string
  /** removed: 값이 들어 있어 보관되는 자산 수. newlyRequired: 값이 빈 자산 수. typeChanged: 값이 들어 있는 자산 수. */
  assets: number
}

/**
 * 옮기기 미리보기 — 옮기기 전에 보이고 확인받는 것(03-flows 20, 03-decisions 6-3 ㄴ (다)).
 * 화면이 이것만 받는다(절대 규칙 2).
 */
export type ClassMoveImpactDto = {
  classId: string
  /** 낙관적 잠금용. 확정 요청에 그대로 돌려준다. */
  version: number
  /** 지금 상위의 경로(대 > 중). 맨 위면 빈 배열. */
  fromParentPath: string[]
  /** 새 상위의 경로. 맨 위로 옮기면 빈 배열. */
  toParentPath: string[]
  fromLevel: number
  toLevel: number
  /** 함께 옮겨지는 하위 분류 수(옮기는 분류는 빼고). */
  childClasses: number
  /** 옮기는 분류와 하위 분류에 붙은 자산 수. */
  assets: number
  removed: MovedAttrDto[]
  newlyRequired: MovedAttrDto[]
  typeChanged: (MovedAttrDto & { from: AttrType; to: AttrType })[]
  /** 막는 까닭. null 이면 옮길 수 있다. 화면의 말은 locales 의 `moveBlocked`. */
  blocked: 'INTO_ITSELF' | 'SAME_PARENT' | 'TOO_DEEP' | 'PARENT_HAS_ASSETS' | null
  /** `PARENT_HAS_ASSETS` 일 때 새 상위의 이름과 자산 수(폐기 포함) — 거절 문장이 쓴다(리뷰 R-425). 그 밖에는 null. */
  parentAssets: { name: string; total: number; disposed: number } | null
}

/** 기본 속성 템플릿 한 줄(03-flows 23). 코드의 상수(`templates.ts`)이고 화면으로 그대로 보낸다. */
export type AttrTemplateAttrDto = { key: string; label: string; type: AttrType; required: boolean; options: string[] | null }

/** 기본 속성 템플릿 하나 — 이름과 줄들. */
export type AttrTemplateDto = { name: string; attrs: AttrTemplateAttrDto[] }

/**
 * 속성 정의 화면의 템플릿 패널이 받는 것. `existing` 은 지금 분류에서 고를 수 없는 키 — 값이 null 이면 이 분류에 이미 있고,
 * 글자면 그 상위 분류에서 물려받았다. `initial` 은 패널을 열 때 보일 템플릿의 순번 — 지금 분류(없으면 상위)의 이름과 맞는
 * 템플릿, 없으면 0(03-flows 23 "패널을 열 때", 03-decisions 13-177).
 */
export type AttrTemplatePanelDto = {
  classId: string; className: string; templates: AttrTemplateDto[]; initial: number; existing: Record<string, string | null>
}

/** 몇 대 · 그중 폐기 몇 대 */
export type UseCountDto = { total: number; disposed: number }

/**
 * 속성 수정 칸이 받는 것(03-decisions 13-60 · 13-69 · 13-95, 리뷰 R-43, 기준 그림 U5). 숫자는 모두 **적용 범위**(정의가 놓인 분류와
 * 그 하위 분류, 같은 키를 따로 정의한 하위는 빠짐)의 자산이다. 자산번호는 막는 문구 안에만 있다 — 자산 목록은 전사 공개다.
 */
export type AttrEditDto = {
  def: AttrDefDto
  /** 정의가 놓인 분류 */
  definedAt: { id: string; name: string }
  /** 적용 범위의 하위 분류 이름(정의가 놓인 분류는 빼고), 트리 순서 */
  scopeNames: string[]
  /** 적용 범위의 자산 수 — **폐기 제외**(13-45 · 13-95 조건 2) */
  liveCount: number
  /** 같은 키를 따로 정의한 다른 분류 이름 — 함께 바뀌지 않는다 */
  others: string[]
  /** 값이 있는 자산 — **폐기를 넣어 센다**(13-95). 0 이 아니면 타입이 잠긴다 */
  valued: UseCountDto
  /** 선택 목록이면 선택지마다 쓰는 자산 수(폐기 포함), 지금 선택지 순서. 아니면 빈 배열 */
  optionUse: (UseCountDto & { value: string })[]
  /** 값이 빈 자산 수 — **폐기 제외**(13-95 조건 1). "빈 자산 n대 보기 →" 와 자산 목록 `?attrEmpty=` 의 줄 수가 이것과 같다 */
  emptyCount: number
  /** 필수로 바꾸면 막는 문구(13-69). 빈 자산이 없으면 null */
  requiredBlock: string | null
}
