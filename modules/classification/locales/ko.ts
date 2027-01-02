import { countText } from '@/core/domain/money-view'
// 화면 문구를 한곳에 모은다. 모듈을 지우면 함께 사라진다.
// JSX 에 한국어를 직접 박지 않는다 — 반만 지키면 모듈을 지울 때 문구가 남는다.
import { common } from '@/core/locales/ko'

type MoveBlock = 'INTO_ITSELF' | 'SAME_PARENT' | 'TOO_DEEP' | 'PARENT_HAS_ASSETS'
type Held = { total: number; disposed: number }

/** "n대(폐기 m대 포함)" — 분류 삭제 · 속성 수정과 같은 형식. 폐기가 없으면 괄호를 붙이지 않는다. */
const heldText = (c: Held) =>
  c.disposed > 0 ? `${countText(c.total)}대(폐기 ${countText(c.disposed)}대 포함)` : `${countText(c.total)}대`

/**
 * 자산이 있는 분류 아래로 분류를 추가 · 이동할 수 없다는 문장(03-flows 20 "하위 분류를 추가할 때", 리뷰 R-425).
 * 분류 추가 칸의 안내 · 추가 api 의 거절 · 이동 미리보기 · 이동 api 의 거절이 모두 이 함수 하나를 쓴다.
 */
function classHasAssets(kind: 'add' | 'move', name: string, held: Held): string {
  return kind === 'add'
    ? `'${name}' 분류에 자산 ${heldText(held)}가 있어 하위 분류를 추가할 수 없습니다. 같은 위치에 새 분류를 추가한 뒤 '${name}' 분류를 그 아래로 이동하십시오.`
    : `'${name}' 분류에 자산 ${heldText(held)}가 있어 그 아래로 이동할 수 없습니다.`
}

const moveBlocked: Record<Exclude<MoveBlock, 'PARENT_HAS_ASSETS'>, string> = {
  INTO_ITSELF: '자기 자신이나 자기 하위 분류 아래로는 이동할 수 없습니다.',
  SAME_PARENT: '지금과 같은 상위 분류입니다. 변경되는 것이 없습니다.',
  TOO_DEEP: '이동하면 하위 분류까지 세어 3단계를 넘습니다. 분류는 대 · 중 · 소 3단계까지입니다.',
}

export const ko = {
  /** 대시보드 시작 순서의 단계(flows/core-common 49, screens/lifecycle-dashboard "시작 순서", 리뷰 R-342) */
  classStartStep: { label: '분류', sub: '노트북 · 모니터', button: '분류 추가' },
  ...common,

  classTitle: '분류',
  classHelp: '자산 분류 체계와 분류별 자산번호 규칙을 관리합니다.',
  classEmpty: '등록된 분류가 없습니다. 화면 위 "분류 추가" 로 대분류를 먼저 만듭니다.',
  // 수정 권한이 없는 사람 — "분류 추가" 를 쓰라는 말을 하지 않는다(03-decisions 13-230, 리뷰 R-133)
  classEmptyView: '등록된 분류가 없습니다.',
  // 좌측 트리 + 우측 수정 칸(03-decisions ⑩ S-4 · S-2, 정본 Ex08, U-12e)
  classAdd: '분류 추가',
  classTreeTitle: '분류 목록',
  /** 분류 목록의 칸 머리(나무 목록, 13-192) */
  classColName: '분류',
  classColCode: '코드',
  classColAssets: '자산',
  classSideLabel: '분류 수정 영역',
  classPickHint: '목록에서 분류를 선택하면 여기서 이름 · 코드를 수정하고 옮깁니다.',
  classPickHintView: '분류를 선택하면 상세가 표시됩니다.', // 수정 권한이 없는 사람(13-230)
  classEditTitle: '분류 수정',
  classNewTitle: '새 분류',
  classMore: '분류 더 보기',
  levelTags: ['', '대분류', '중분류', '소분류'],
  leafTag: '최하위 분류',
  className: '분류 이름',
  classCode: '분류 코드',
  classCodeHelp: '영문 대문자 2~4자. 자산번호의 분류 자리에 들어갑니다.',
  // 내용연수(리뷰 R-99, screens "다른 화면에 더하는 칸", 03-decisions 13-187)
  lifeYears: '내용연수(년)',
  lifeInherit: (years: number) => `비우면 상위 분류를 따름 · ${years}년`,
  lifeNone: '비우면 없음',
  /** 보조저장매체 표시(screens "분류", 13-255). 위에서 켜면 하위는 켜진 채 바꿀 수 없다 */
  removableMedia: '보조저장매체',
  removableInherited: '상위 분류를 따름',
  // 보안시스템 표시(13-314 · 리뷰 R-266, 기준 그림 security-systems-1222) — 뜻은 title
  securitySystem: '보안시스템',
  securitySystemTitle: '정기 점검 정책 검토 대상',
  lifeRange: '내용연수는 1 ~ 20 사이의 정수로 입력하십시오.',
  nextNo: '다음 번호 미리보기',
  nextNoNote: '등록할 때 정해집니다 — 그사이 다른 자산이 등록되면 뒤로 밀립니다.',
  parentNone: '없음 (대분류)',
  classTreeNote: '숫자는 하위 분류를 포함한 자산 수입니다(폐기 제외 — 자산 목록의 "전체" 는 폐기를 포함합니다).',
  classAssetCount: (n: number) => `${n}대`,
  saved: '저장했습니다.',
  warnTitle: '상위 분류를 이동할 때',
  warnLines: [
    '자산이 붙은 최하위 분류 아래로는 이동할 수 없습니다. 이동하면 그 분류가 최하위가 아니게 되어 자산의 분류가 모호해집니다.',
    '이동해도 분류 코드와 이미 발급된 자산번호는 변경되지 않습니다.',
    '이동한 사람 · 시각 · 이전 상위 분류는 변경 이력에 남습니다.',
  ],
  colCode: '코드',
  colLevel: '단계',
  levels: ['', '대', '중', '소'],
  parentLabel: '상위 분류',
  parentRoot: '(대분류로 추가)',
  nameLabel: '이름',
  codeLabel: '코드',
  move: '이동',
  moveTitle: '이동',
  moveTo: '새 상위 분류',
  moveToRoot: '(맨 위 — 대분류로)',
  movePick: '새 상위 분류를 선택하면 변경되는 내용이 표시됩니다.',
  classMoveConfirm: '이동 확정',
  moveLevel: '단계',
  moveChildren: '함께 이동하는 하위 분류',
  moveAssets: '영향을 받는 자산',
  moveRemoved: '제외되는 속성 — 값은 삭제하지 않고 보관합니다',
  moveRemovedCount: '건의 자산에 값이 있습니다',
  moveNewlyRequired: '새로 필수가 되는 속성 — 값이 빈 자산은 다음에 수정할 때 채워야 저장됩니다',
  moveNewlyRequiredCount: '건의 자산이 비어 있습니다',
  moveTypeChanged: '형식이 변경되는 속성 — 이미 들어간 값이 새 형식에 맞지 않을 수 있습니다',
  moveNone: '없음',
  moveKeep: '분류 코드와 자산번호는 변경되지 않습니다.',
  moveDone: '이동했습니다.',
  moveRoot: '맨 위',
  classHasAssets,
  /** 이동 미리보기 · 거절의 이유 한 줄. 자산이 있는 상위는 그 이름과 대수를 넣는다(리뷰 R-425). */
  moveBlockedText: (i: { blocked: MoveBlock | null; parentAssets: ({ name: string } & Held) | null }) =>
    i.parentAssets
      ? classHasAssets('move', i.parentAssets.name, i.parentAssets)
      : moveBlocked[(i.blocked ?? 'SAME_PARENT') as Exclude<MoveBlock, 'PARENT_HAS_ASSETS'>],

  attrTitle: '속성 정의',
  attrHelp: '자산 등록 시 분류별로 입력받을 항목을 정의합니다.',
  // 화면 안내(시안 Attributes "속성 정의 사용 안내", 단계 U-6). 분류는 이 안내 아래의 목록에서 고른다(리뷰 R-77 라).
  attrGuideTitle: '속성 정의 사용 안내',
  attrGuideSteps: [
    { title: '1 분류 선택', body: '아래 분류 목록에서 속성을 추가할 분류를 선택합니다. (예: 노트북)' },
    { title: '2 속성 추가', body: '해당 분류에만 필요한 입력 항목을 추가합니다. (예: 메모리, MDM 등록)' },
    { title: '3 등록 화면 확인', body: '추가한 항목이 자산 등록 화면에 표시되는지 자산 등록 화면에서 확인합니다.' },
  ],
  // 빈 분류 — "속성 추가" 는 머리의 주 단추다(13-119). 추가할 수 없는 사람에게는 할 일을 적지 않는다(리뷰 R-77 라)
  attrEmpty: "이 분류에는 속성이 없습니다. 화면 위 '속성 추가' 로 첫 속성을 추가하십시오.",
  attrEmptyReadOnly: '이 분류에는 속성이 없습니다.',
  attrPickClass: '분류를 먼저 선택하십시오.',
  attrClassGone: '선택한 분류가 없습니다. 삭제되었을 수 있습니다. 다시 선택하십시오.',
  /** 머리 주 단추 · 추가 칸(13-119, 리뷰 R-47) — 예전에는 표 아래 늘 펼쳐진 폼, 분류 고르기는 "불러오기" 단추였다 */
  attrAdd: '속성 추가',
  attrAddClose: '속성 추가 닫기',
  colKey: '키',
  colLabel: '라벨',
  colAttrType: '타입',
  colRequired: '필수',
  colOrder: '순서',
  colSource: '출처',
  required: '필수',
  inherited: '상위에서 물려받음',
  keyLabel: '키',
  /** 키 규칙 — 칸의 도움말 · api · service 가 같은 문장으로 거부한다(03-flows 23 키 규칙 `/^[a-z][a-z0-9_]{0,29}$/`, 리뷰 R-77 마) */
  attrKeyRule: '키는 영소문자로 시작하고 영소문자 · 숫자 · 밑줄로 30자까지 입력하십시오.',
  labelLabel: '라벨',
  typeLabel: '타입',
  optionsLabel: '선택지 (쉼표로 구분)',

  // 기본 속성 템플릿(03-flows 23, 시안 Attributes, 단계 U-11)
  attrTplOpen: '기본 속성 템플릿',
  attrTplOpenEmpty: '기본 속성 템플릿에서 가져오기',
  attrTplTitle: '기본 속성 템플릿',
  attrTplTarget: (name: string) => `${name}에 추가`,
  attrTplClose: '닫기',
  attrTplHelp: '자산 관리에서 자주 쓰는 속성을 묶어 둔 양식입니다. 필요한 항목만 선택해 지금 분류에 추가하고, 나머지는 직접 추가하십시오.',
  attrTplCount: (all: number, free: number) => `${all}개 · 새로 추가할 수 있는 것 ${free}개`,
  attrTplAll: '전체 선택',
  attrTplExists: '이미 있음',
  attrTplInherited: (name: string) => `${name}에서 물려받음`,
  // 타입의 다섯 값(06-glossary "화면 표기 단어집", 리뷰 R-44) — 기술 용어는 옮기지 않는다: 텍스트 · 선택 목록
  attrTplType: { text: '텍스트', number: '숫자', date: '날짜', boolean: '예 / 아니요', select: '선택 목록' } as Record<string, string>,
  attrTplSelect: (options: string) => `선택 목록 (${options})`,
  attrTplNote: '이미 있는 항목(이 분류나 상위 분류에 같은 키가 있음)은 선택할 수 없습니다. 가져온 항목은 직접 추가한 항목과 똑같이 수정하고 삭제할 수 있습니다.',
  /** 항목 체크 칸 묶음의 이름(화면에는 숨김 — 읽기 프로그램용) */
  attrTplRows: (name: string) => `${name} 템플릿 항목`,
  attrTplPicked: (n: number) => `${n}개 선택`,
  attrTplCancel: '취소',
  attrTplAdd: (n: number) => `선택한 ${n}개 추가`,
  attrEmptyTemplate: "이 분류에는 속성이 없습니다. 기본 속성 템플릿에서 가져오거나 화면 위 '속성 추가' 로 첫 속성을 추가하십시오.",

  // 속성 수정 칸(03-decisions 13-60 · 13-69 · 13-95, 리뷰 R-43, 기준 그림 U5). 막는 문구는 서버(service)와 칸이 같은 함수를 쓴다.
  attrEdit: '수정',
  attrEditTitle: '속성 수정',
  attrEditSide: '속성 수정 칸',
  attrEditPick: '줄 끝의 "수정" 을 누르면 여기에서 수정합니다.',
  attrEditGone: '수정할 속성이 없습니다. 삭제되었을 수 있습니다.',
  attrEditClose: '속성 수정 닫기',
  attrMore: (label: string) => `${label} 더 보기`,
  attrDefinedAt: '정의된 곳',
  attrScope: (name: string, under: string[], n: number) =>
    under.length > 0 ? `${name} 및 하위 분류(${under.join(' · ')})에 적용 · ${n}대` : `${name}에 적용 · ${n}대`,
  attrScopeNote: '폐기한 자산은 세지 않습니다.',
  attrOthers: (names: string[], key: string) => `${names.join(' · ')}에도 같은 키 ${key} 가 있지만 따로 정의된 것이라 함께 변경되지 않습니다.`,
  attrLocked: '잠금',
  attrKeyWhy: '가져오기 · 내보내기의 열 이름이라 변경하지 않습니다',
  /** 값이 있는 자산 — 폐기를 넣어 센다(13-95). 폐기가 있으면 괄호 */
  attrCount: (n: number, disposed: number) => (disposed > 0 ? `${n}대(폐기 ${disposed}대 포함)` : `${n}대`),
  attrTypeLocked: (count: string) => `값이 있는 자산 ${count} — 값이 없을 때만 변경됩니다`,
  attrTypeBlocked: (count: string) => `값이 있는 자산이 ${count} 있어 타입을 변경할 수 없습니다.`,
  /** 필수로 바꿀 때 막는 문구(13-69) — 분류 이름 + 끝번호, 분류마다 " / ", 10대가 넘으면 "외 n대" */
  attrRequiredBlocked: (groups: { name: string; tails: string[] }[], rest: number) =>
    `[${groups.map((g) => `${g.name} ${g.tails.join(' · ')}`).join(' / ')}${rest > 0 ? ` 외 ${rest}대` : ''}]에 값이 비어 있어 필수로 지정할 수 없습니다.`,
  attrEmptyLink: (n: number) => `빈 자산 ${n}대 보기 →`,
  attrOptions: '선택지 · 순서',
  attrOptionUp: (v: string) => `${v} 위로`,
  attrOptionDown: (v: string) => `${v} 아래로`,
  attrOptionRemove: (v: string) => `${v} 삭제`,
  attrOptionMoved: (v: string, pos: number, n: number) => `${v} — ${n}개 중 ${pos}번째`,
  attrOptionInUse: (v: string, count: string) => `선택지 "${v}" 를 쓰는 자산이 ${count} 있어 삭제할 수 없습니다.`,
  attrOptionNew: '새 선택지',
  attrOptionAdd: '선택지 추가',
  attrOptionBlank: '선택지에 빈 값을 둘 수 없습니다.',
  attrOptionDup: (v: string) => `선택지 "${v}" 가 두 번 있습니다.`,
  attrOptionNone: '선택 목록은 선택지를 하나 이상 입력해야 합니다.',
  attrOrder: '표 안 순서',
  attrCancel: '취소',
  attrSave: '저장',
  attrSaving: '저장 중…',
  attrRemoveFailed: '삭제하지 못했습니다.',
  // 삭제 확인 창(confirm-0101 "새로 표시하는 곳", 리뷰 R-389)
  attrDeleteTitle: (label: string) => `'${label}' 속성을 삭제합니까?`,
  attrDeleteLost: (n: number) => `자산 ${countText(n)}대에 입력한 값이 표시되지 않습니다.`,
  attrDeleteFeature: '이 속성을 사용하는 알림 · 점검에서도 제외됩니다.',
  classDeleteTitle: (name: string) => `'${name}' 분류를 삭제합니까?`,
  classDeleteDefs: (n: number) => `이 분류의 속성 정의 ${countText(n)}개도 삭제됩니다.`,
} as const
