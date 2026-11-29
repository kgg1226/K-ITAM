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
}

/** 다른 모듈이 쓰는 경로 표시용. 대 > 중 > 소. `ids` 는 같은 순서의 분류 id — 속성이 어느 단계에서 왔는지 이름을 찾을 때 쓴다. */
export type ClassPathDto = { id: string; ids: string[]; names: string[]; codes: string[] }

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
}

/** 기본 속성 템플릿 한 줄(03-flows 23). 코드의 상수(`templates.ts`)이고 화면으로 그대로 보낸다. */
export type AttrTemplateAttrDto = { key: string; label: string; type: AttrType; required: boolean; options: string[] | null }

/** 기본 속성 템플릿 하나 — 이름과 줄들. */
export type AttrTemplateDto = { name: string; attrs: AttrTemplateAttrDto[] }

/**
 * 속성 정의 화면의 템플릿 패널이 받는 것. `existing` 은 지금 분류에서 고를 수 없는 키 — 값이 null 이면 이 분류에 이미 있고,
 * 글자면 그 상위 분류에서 물려받았다.
 */
export type AttrTemplatePanelDto = { classId: string; className: string; templates: AttrTemplateDto[]; existing: Record<string, string | null> }
