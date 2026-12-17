import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  title: '보안 지원 종료',
  help: '설치된 OS 의 보안 지원이 끝난 자산입니다. 업그레이드로 해결되는 것과 기기를 바꿔야 하는 것을 나눠 보여줍니다.',

  colAsset: '자산',
  colOs: 'OS',
  colEol: '보안 지원 종료',
  colVerdict: '판정',
  colModel: '모델',
  colMaxOs: '상위 OS 지원',
  colConfirm: '확인',

  editionGuessed: '에디션 미확인',
  editionGuessedHelp: '에디션이 적혀 있지 않아 그 릴리스에서 가장 이른 종료일을 적용했습니다. 에디션을 적으면 정확해집니다.',
  notCollected: '종료일 미수집',
  /**
   * 판정하지 못한 자산의 수. **한 번도 수집하지 않았으면**(수집일 없음) 범위 밖이 아니라 아직 안 모은 것이다(03-decisions 13-152 ①,
   * 리뷰 R-63 바). "수집 범위 밖" 은 수집한 뒤에만
   */
  notCollectedCount: (n: number, fetchedOn: string | null) =>
    fetchedOn === null
      ? `아직 OS 릴리스를 수집하지 않아 자산 ${n}건을 판정하지 못했습니다.`
      : `OS 릴리스가 수집 범위 밖인 자산 ${n}건이 있습니다. 판정하지 못했습니다.`,
  notCollectedHelp: '이 릴리스가 아직 수집되지 않았습니다. 다음 수집에서 들어오거나, 벤더가 종료일을 발표하지 않은 것입니다.',
  holdHelp: '이 모델의 상위 OS 지원이 등록되지 않아 판정을 미뤘습니다. 등록하면 업그레이드와 교체가 갈립니다.',
  needsRecheck: '재확인 필요',
  needsRecheckHelp: 'OS 가 바뀌어 이전 확인이 무효가 되었습니다.',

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
  policyDoc: '벤더 문서',

  hwTitle: '하드웨어 상위 OS 지원',
  hwHelp: '이 모델이 올라갈 수 있는 가장 높은 OS 를 적습니다. 공개 API 가 없어 신규 OS 발표 시 직접 갱신합니다.',
  hwModel: '모델',
  hwMaxOs: '상위 OS',
  hwMaxOsHint: '제품과 릴리스를 함께 적습니다. 예: windows 11-24h2',
  hwAdd: '등록',
  hwSave: '저장',
  hwRemove: '삭제',
  // 빈 칸 문구는 읽는 사람이 할 수 있는 일만 말한다(03-decisions 13-174 ⑥) — 뒷 문장은 등록할 수 있는 사람에게만
  hwEmpty: '등록된 모델이 없습니다.',
  hwEmptyAdd: '등록하면 판정 보류가 풀립니다.',

  empty: '보안 지원이 끝난 자산이 없습니다.',

  // 자산 상세 "끝나는 날" 의 보안 지원 종료 줄(screens.md "끝나는 날", 03-decisions 13-97 · 리뷰 R-52)
  /** 자산 상세 "라이프사이클" 축의 ◆ 이름(lifecycle-1217 README) */
  lifeEosLabel: '보안 지원 종료',
  lifeEosHelp: 'OS · 기기의 보안 업데이트가 끝나는 날',
  noOs: 'OS 가 적힌 자산이 없습니다. 자산 등록 화면에서 OS 제품과 릴리스를 적으면 판정이 시작됩니다.',
} as const
