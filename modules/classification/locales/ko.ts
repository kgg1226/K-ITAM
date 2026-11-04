// 화면 문구를 한곳에 모은다. 모듈을 지우면 함께 사라진다.
export const ko = {
  classTitle: '분류 관리',
  classHelp: '대 · 중 · 소 3단계까지 만들 수 있습니다. 자산번호의 {분류} 자리에 코드가 들어갑니다.',
  classEmpty: '등록된 분류가 없습니다. 먼저 대분류를 추가하세요.',
  attrTitle: '속성 정의',
  attrHelp: '여기 적은 칸이 자산 등록 화면과 목록 열과 내보내기 칼럼을 함께 만듭니다.',
  attrEmpty: '이 분류에는 속성이 없습니다. 상위 분류에서 물려받은 것만 아래에 보입니다.',
  attrPickClass: '분류를 먼저 고르세요.',
  inherited: '상위에서 물려받음',
  add: '추가',
  save: '저장',
  remove: '삭제',
  cancel: '취소',
} as const
