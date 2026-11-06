// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  listTitle: '자산',
  listHelp: '필터는 주소에 남으므로 새로고침하거나 링크를 넘겨도 유지됩니다.',
  listEmpty: '등록된 자산이 없습니다. [자산 등록] 으로 시작하세요.',
  colNo: '자산번호',
  colOpStatus: '운영 상태',
  colTags: '꼬리표',
  colWarranty: '보증',

  opStatus: {
    IN_USE: '사용 중', WIPE_PENDING: '초기화 대기', IN_STOCK: '재고',
    REPAIR: '수리 중', DISPOSED: '폐기',
  } as Record<string, string>,
  incidentStatus: {
    NONE: '', SUSPECT_LOST: '분실 의심', INVESTIGATING: '조사 중', LOST: '분실',
  } as Record<string, string>,
  auditTag: '실사 미확인',
  expired: '만료',
  dLeft: '일 남음',

  colIncident: '사고 상태',
  filterHolder: '보유자',
  filterOrg: '조직',
  filterWarranty: '보증 만료',
  filterEol: '지원 종료',
  filterAudit: '점검 필요만',
  windowMonth: '이번 달',
  windowPast: '지남',
  warrantyEnded: '보증 종료',
  eolEnded: '지원 종료',
  searchAsset: '자산번호 · 이름 · 시리얼',
  find: '조회',

  assetNewTitle: '자산 등록',
  editTitle: '자산 수정',
  formHelp: '분류를 먼저 고르면 그 분류의 입력칸이 나타납니다. 자산번호는 저장할 때 양식에서 자동으로 붙습니다.',
  fieldName: '이름',
  fieldSerial: '시리얼',
  fieldClass: '분류',
  fieldModel: '모델명',
  fieldOsProduct: 'OS',
  fieldOsRelease: 'OS 버전',
  fieldOsEdition: 'OS 에디션',
  fieldWarranty: '보증 만료일',
  fieldEol: '내용연수 만료일',
  attrsTitle: '분류별 속성',

  detailBasic: '기본 정보',
  detailCia: 'CIA 등급',
  detailEvents: '변경 이력',
  ciaSource: { INHERITED: '직무에서 물려받음', MANUAL: '직접 지정' } as Record<string, string>,

  action: {
    ASSIGN: '배정', RETURN: '회수 접수', WIPE_DONE: '초기화 완료',
    REPAIR_IN: '수리 입고', REPAIR_OUT: '수리 완료', DISPOSE: '폐기',
  } as Record<string, string>,
  eventType: {
    REGISTER: '등록', ASSIGN: '배정', RETURN: '회수 접수', WIPE_DONE: '초기화 완료',
    REPAIR_IN: '수리 입고', REPAIR_OUT: '수리 완료', DISPOSE: '폐기',
    GRADE_CHANGE: '등급 변경', ATTR_CHANGE: '속성 변경', FIELD_CHANGE: '정보 수정',
  } as Record<string, string>,
  pickHolder: '보유자',
  repairTo: '어디로 돌려보낼지',
  wipeNote: '초기화를 완료하면 보유자가 비워지고 등급이 1/1/1 로 내려갑니다.',
  disposeNote: '폐기는 되돌릴 수 없습니다.',

  dashTitle: '대시보드',
  dashTotal: '전체 자산',
  dashWipe: '초기화 대기',
  dashAudit: '실사 미확인',
  dashWarranty: '이번 달 보증 만료',
  dashByStatus: '상태별 분포',
  dashEmpty: '아직 자산이 없습니다. [자산 등록] 으로 시작하세요.',

  addAsset: '자산 등록',
  back: '목록으로',
} as const
