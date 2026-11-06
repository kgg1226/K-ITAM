// 화면 문구를 한곳에 모은다. 모듈을 지우면 함께 사라진다.
// JSX 에 한국어를 직접 박지 않는다 — 반만 지키면 모듈을 지울 때 문구가 남는다.
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  classTitle: '분류 관리',
  classHelp: '대 · 중 · 소 3단계까지 만들 수 있습니다. 자산번호의 {분류} 자리에 코드가 들어갑니다.',
  classEmpty: '등록된 분류가 없습니다. 아래에서 대분류를 먼저 추가하세요.',
  colCode: '코드',
  colLevel: '단계',
  levels: ['', '대', '중', '소'],
  parentLabel: '상위 분류',
  parentRoot: '(대분류로 추가)',
  nameLabel: '이름',
  codeLabel: '코드',

  attrTitle: '속성 정의',
  attrHelp: '여기 적은 칸이 자산 등록 화면과 목록 열과 내보내기 칼럼을 함께 만듭니다.',
  attrEmpty: '이 분류에는 속성이 없습니다. 아래에서 첫 속성을 추가하세요.',
  attrPickClass: '분류를 먼저 고르세요.',
  attrClassGone: '고른 분류가 없습니다. 지워졌을 수 있습니다. 다시 고르세요.',
  attrLoad: '불러오기',
  colKey: '키',
  colLabel: '라벨',
  colAttrType: '타입',
  colRequired: '필수',
  colOrder: '순서',
  colSource: '출처',
  required: '필수',
  inherited: '상위에서 물려받음',
  keyLabel: '키',
  labelLabel: '라벨',
  typeLabel: '타입',
  optionsLabel: '선택지 (쉼표로 구분)',

  rename: '이름 바꾸기',
} as const
