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

/** 트리 한 노드. children 이 비면 말단이다. */
export type ClassNodeDto = ClassDto & { children: ClassNodeDto[] }

/** 다른 모듈이 쓰는 경로 표시용. 대 > 중 > 소 */
export type ClassPathDto = { id: string; names: string[]; codes: string[] }
