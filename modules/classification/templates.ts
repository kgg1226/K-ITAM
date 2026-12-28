// 기본 속성 템플릿(03-flows 23, 03-decisions U-24, 단계 U-11). **코드의 상수**다 — 표를 두지 않는다.
// 고치려면 03-flows 23 의 표부터 고치고 여기를 맞춘다. tests/arch/attr-templates.test.ts 가 그 표 · 키 규칙 · 형식 ·
// 예약 키(02-data-model "attr_def")와 맞춰 본다. **비밀 값은 넣지 않는다** — 라이선스 키 · 비밀번호 대신 "보관 위치" 를 적는다.
import type { AttrTemplateDto } from './dto'

const text = (key: string, label: string, required = false) => ({ key, label, type: 'text' as const, required, options: null })
const num = (key: string, label: string) => ({ key, label, type: 'number' as const, required: false, options: null })
const date = (key: string, label: string) => ({ key, label, type: 'date' as const, required: false, options: null })
const bool = (key: string, label: string) => ({ key, label, type: 'boolean' as const, required: false, options: null })
const pick = (key: string, label: string, options: string[], required = false) => ({ key, label, type: 'select' as const, required, options })

export const ATTR_TEMPLATES: readonly AttrTemplateDto[] = [
  {
    name: '문서',
    attrs: [
      text('storage_location', '보관 위치'),
      pick('doc_format', '형태', ['전자', '종이']),
      pick('confidentiality', '기밀 구분', ['공개', '내부', '대외비']),
      bool('contains_pii', '개인정보 포함'),
      pick('retention', '보존 기간', ['1년', '3년', '5년', '영구']),
      text('owner_dept', '관리 부서'),
    ],
  },
  {
    name: '노트북 · 데스크톱',
    attrs: [
      text('maker', '제조사', true),
      text('cpu', 'CPU'),
      pick('ram', '메모리', ['8 GB', '16 GB', '32 GB', '64 GB']),
      pick('storage', '저장 공간', ['256 GB', '512 GB', '1 TB', '2 TB']),
      bool('mdm', 'MDM 등록'),
      bool('disk_enc', '디스크 암호화'),
      text('mac_address', 'MAC 주소'),
      text('purchase_vendor', '구매처'),
    ],
  },
  {
    name: '모니터',
    attrs: [
      text('maker', '제조사', true),
      num('screen_inch', '화면 크기(인치)'),
      pick('resolution', '해상도', ['FHD', 'QHD', '4K', '5K']),
      text('ports', '입력 단자'),
    ],
  },
  {
    name: '모바일',
    attrs: [
      text('maker', '제조사', true),
      pick('storage', '저장 공간', ['128 GB', '256 GB', '512 GB']),
      bool('mdm', 'MDM 등록'),
      text('imei', '단말 식별번호(IMEI)'),
    ],
  },
  {
    name: '서버 · 네트워크',
    attrs: [
      text('maker', '제조사', true),
      text('install_location', '설치 위치'),
      text('rack', '랙 위치'),
      text('mgmt_ip', '관리 IP'),
      text('firmware', '펌웨어 버전'),
    ],
  },
  {
    name: '클라우드',
    attrs: [
      // 자원 ID — 클라우드 목록 대조의 열쇠(03-flows 31 · 13-280). 예 i-0a1b2c3d4e5f · 버킷 이름
      text('resource_id', '자원 ID'),
      pick('provider', '제공자', ['AWS', 'GCP', 'Azure', '기타']),
      text('cloud_account', '계정 ID'),
      text('region', '리전'),
      text('resource_type', '자원 종류'),
      pick('environment', '환경', ['운영', '검증', '개발']),
      bool('stores_pii', '개인정보 저장'),
      bool('backup', '백업'),
    ],
  },
  {
    name: '도메인',
    attrs: [
      text('registrar', '등록 기관'),
      date('domain_expires', '만료일'),
      bool('auto_renew', '자동 갱신'),
      text('dns_provider', 'DNS 관리처'),
      date('ssl_expires', 'SSL 인증서 만료일'),
    ],
  },
  {
    // 보호설비(03-flows 23 · 26, 03-decisions 13-317 · 리뷰 R-269). 설치 위치는 설치 위치 목록과 같은 열쇠, 마지막 점검일은 정기 점검이 채우는 자동값
    name: '보호설비',
    attrs: [
      pick('equip_kind', '종류', ['UPS', '항온항습', '화재감지', '소화', '누수감지', '비상발전기', '기타']),
      text('install_location', '설치 위치'),
      text('capacity', '용량'),
      // 점검 주기는 필수 — 비면 분기 점검 대상에서 빠지므로(13-354 · 리뷰 R-298)
      pick('inspect_cycle', '점검 주기', ['분기', '반기', '연 1회'], true),
      date('last_inspected', '마지막 점검일'),
    ],
  },
  {
    // 무선 AP(03-flows 23 · 26, 03-decisions 13-320 · 리뷰 R-272). 암호화 방식 · 관리자 비밀번호는 약한 설정 판정의 재료 — 비밀번호 값은 받지 않고 변경 여부만
    name: '무선 AP',
    attrs: [
      // 용도는 필수 — 비면 완료 창의 업무 · 외부인 줄에 세지 못한다(합계에만)
      pick('ap_use', '용도', ['업무', '외부인'], true),
      pick('wifi_encryption', '암호화 방식', ['WPA3', 'WPA2-Enterprise', 'WPA2-Personal', 'WPA', 'WEP', '없음']),
      pick('admin_pw', '관리자 비밀번호', ['변경함', '기본값']),
    ],
  },
]
