import { countText } from '@/core/domain/money-view'
import { common } from '@/core/locales/ko'

export const ko = {
  // 설치 가능한 최신 OS 삭제 확인 창(confirm-0101 "새로 표시하는 곳", 리뷰 R-389)
  hwDeleteTitle: (model: string) => `'${model}' 모델의 설치 가능한 최신 OS를 삭제합니까?`,
  hwDeleteHold: (n: number) => `자산 ${countText(n)}대가 "판정 보류"로 변경됩니다.`,
  ...common,

  title: '보안 지원 종료',

  colAsset: '자산',
  colOs: 'OS',
  colEol: '보안 지원 종료',
  colVerdict: '판정',
  colModel: '모델',
  colMaxOs: '설치 가능한 최신 OS',
  colConfirm: '확인',

  editionGuessed: '에디션 미확인',
  editionGuessedHelp: '에디션이 입력되어 있지 않아 그 릴리스에서 가장 이른 종료일을 적용했습니다. 에디션을 입력하면 정확해집니다.',
  notCollected: '종료일 미수집',
  /** 상세 버전이 없는 자산(screens/eol, 13-444 · R-414) — "OS 상세 버전이 없는 자산 2대", 건수가 링크 */
  osDetailNone: 'OS 상세 버전이 없는 자산',
  osDetailNoneCount: (n: number) => `${countText(n)}대`,
  /**
   * 판정하지 못한 자산의 수. **한 번도 수집하지 않았으면**(수집일 없음) 범위 밖이 아니라 아직 안 모은 것이다(03-decisions 13-152 ①,
   * 리뷰 R-63 바). "수집 범위 밖" 은 수집한 뒤에만
   */
  notCollectedCount: (n: number, fetchedOn: string | null) =>
    fetchedOn === null
      ? `아직 OS 릴리스를 수집하지 않아 자산 ${n}건을 판정하지 못했습니다.`
      : `OS 릴리스가 수집 범위 밖인 자산 ${n}건이 있습니다. 판정하지 못했습니다.`,
  notCollectedHelp: '이 릴리스가 아직 수집되지 않았습니다. 다음 수집에서 들어오거나, 제조사가 종료일을 발표하지 않은 것입니다.',
  holdHelp: '이 모델의 설치 가능한 최신 OS가 등록되지 않아 판정을 보류했습니다.',
  needsRecheck: '재확인 필요',
  /** 대시보드 오늘 할 일 "재확인 필요" 의 사유(13-376 ④) */
  recheckReason: { OS: 'OS 변경', VERDICT: '판정 변경' } as Record<'OS' | 'VERDICT', string>,
  needsRecheckHelp: 'OS 가 변경되어 이전 확인이 무효가 되었습니다.',
  /** 판정이 바뀐 줄의 "재확인 필요" title(13-366 ⑤ 보충, screens /eol) */
  needsRecheckVerdictHelp: '판정이 변경되어 이전 확인이 무효가 되었습니다.',
  /** 판정 글의 title — 출처(13-366 ③, screens /eol) */
  sourceDevice: (day: string) => `PC 관리 프로그램 · ${day}`,
  sourceModel: '모델 값',
  /** 업그레이드 불가 이유(06-glossary 화면 표기 단어집) — 무엇이 어떻다는 명사구 */
  upgradeReason: {
    RAM: '메모리 부족',
    STORAGE: '저장 공간 부족',
    PROCESSOR: '프로세서 미지원',
    TPM: '보안 칩 미지원',
    SECURE_BOOT: '보안 부팅 미지원',
    OS: '현재 OS 미지원',
  },
  reasonMore: (n: number) => `외 ${n}`,

  /** 표 위 요약 칸 넷(13-193 ②, screens "표기 다듬기") — 판정 건수 셋과 마지막 수집. 이름 위 · 값 아래 */
  statsLabel: '보안 지원 종료 요약',
  fetchedLabel: '마지막 수집',
  notFetchedShort: '아직 안 함',
  statCount: (n: number) => `${n}대`,
  daysPast: (n: number) => (n >= 0 ? `${n}일 지남` : `${-n}일 남음`),
  limited: (shown: number, total: number) =>
    `${total}건 중 ${shown}건만 보입니다. 범위를 좁혀 다시 보십시오.`,

  confirm: '확인',
  confirmed: (on: string) => `${on} 확인`,
  policyDoc: '제조사 문서',

  hwTitle: '모델별 설치 가능한 최신 OS',
  // 구획 정의는 제목의 title 로만(13-247 ①, 리뷰 R-228)
  hwHelp: '이 모델에 설치할 수 있는 가장 최신 OS입니다. 새 OS가 발표되어도 자동으로 변경되지 않습니다.',
  hwModel: '모델',
  hwMaxOs: '설치 가능한 최신 OS',
  /** 설치 가능한 최신 OS 의 둘째 칸(13-450 · 리뷰 R-420) */
  hwRelease: '버전',
  hwAdd: '등록',
  hwSave: '저장',
  hwRemove: '삭제',
  // 빈 칸 문구는 읽는 사람이 할 수 있는 일만 말한다(03-decisions 13-174 ⑥) — 뒷 문장은 등록할 수 있는 사람에게만
  hwEmpty: '등록된 모델이 없습니다.',

  empty: '보안 지원이 종료된 자산이 없습니다.',

  // 자산 상세 "끝나는 날" 의 보안 지원 종료 줄(screens.md "끝나는 날", 03-decisions 13-97 · 리뷰 R-52)
  /** 자산 상세 "라이프사이클" 축의 ◆ 이름(lifecycle-1217 README) */
  lifeEosLabel: '보안 지원 종료',
  lifeEosHelp: 'OS · 기기의 보안 업데이트가 끝나는 날',
  // 빈 상태는 첫 줄만(13-222 ⑧ · 13-247, 리뷰 R-228)
  noOs: 'OS 가 입력된 자산이 없습니다.',
} as const
