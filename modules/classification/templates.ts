// 기본 속성 템플릿(03-flows 23, 03-decisions U-24, 단계 U-11). **코드의 상수**다 — 표를 두지 않는다.
// 고치려면 03-flows 23 의 표부터 고치고 여기를 맞춘다. tests/arch/attr-templates.test.ts 가 그 표 · 키 규칙 · 형식 ·
// 예약 키(02-data-model "attr_def")와 맞춰 본다. **비밀 값은 넣지 않는다** — 라이선스 키 · 비밀번호 대신 "보관 위치" 를 적는다.
import type { AttrTemplateDto } from './dto'

const text = (key: string, label: string, required = false) => ({ key, label, type: 'text' as const, required, options: null })
const num = (key: string, label: string) => ({ key, label, type: 'number' as const, required: false, options: null })
const date = (key: string, label: string) => ({ key, label, type: 'date' as const, required: false, options: null })
const bool = (key: string, label: string) => ({ key, label, type: 'boolean' as const, required: false, options: null })
const pick = (key: string, label: string, options: string[]) => ({ key, label, type: 'select' as const, required: false, options })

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
    name: '소프트웨어 (설치형)',
    attrs: [
      text('vendor', '공급사'),
      pick('license_type', '라이선스 형태', ['영구', '구독', '오픈소스']),
      text('sw_version', '버전'),
      num('install_count', '설치 수'),
      text('license_key_location', '라이선스 키 보관 위치'),
    ],
  },
  {
    name: '클라우드',
    attrs: [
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
]
