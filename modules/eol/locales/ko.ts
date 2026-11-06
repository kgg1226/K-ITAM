export const ko = {
  title: '보안 지원 종료',
  help: '설치된 OS 의 보안 지원이 끝난 자산입니다. 업그레이드로 해결되는 것과 기기를 바꿔야 하는 것을 나눠 보여줍니다.',

  verdict: {
    NONE: '조치 없음',
    UPGRADE: 'OS 업그레이드 필요',
    REPLACE: '기기 교체',
    HOLD: '판정 보류',
  } as const,

  colAsset: '자산',
  colHolder: '사용자',
  colOs: 'OS',
  colEol: '보안 지원 종료',
  colVerdict: '판정',
  colModel: '모델',
  colMaxOs: '상위 OS 지원',
  colConfirm: '확인',

  editionGuessed: '에디션 미확인',
  editionGuessedHelp: '에디션이 적혀 있지 않아 그 릴리스에서 가장 이른 종료일을 적용했습니다. 에디션을 적으면 정확해집니다.',
  notCollected: '종료일 미수집',
  notCollectedCount: (n: number) =>
    `OS 릴리스가 수집 범위 밖인 자산 ${n}건이 있습니다. 판정하지 못했습니다.`,
  notCollectedHelp: '이 릴리스가 아직 수집되지 않았습니다. 다음 수집에서 들어오거나, 벤더가 종료일을 발표하지 않은 것입니다.',
  holdHelp: '이 모델의 상위 OS 지원이 등록되지 않아 판정을 미뤘습니다. 등록하면 업그레이드와 교체가 갈립니다.',
  needsRecheck: '재확인 필요',
  needsRecheckHelp: 'OS 가 바뀌어 이전 확인이 무효가 되었습니다.',

  fetchedOn: (on: string) => `수집일 ${on}`,
  notFetched: '아직 수집되지 않았습니다',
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
  hwEmpty: '등록된 모델이 없습니다. 등록하면 판정 보류가 풀립니다.',

  empty: '보안 지원이 끝난 자산이 없습니다.',
  noOs: 'OS 가 적힌 자산이 없습니다. 자산 등록 화면에서 OS 제품과 릴리스를 적으면 판정이 시작됩니다.',
  failed: '처리하지 못했습니다.',
} as const
