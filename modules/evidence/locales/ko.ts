// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  exportTitle: '내보내기',
  exportHelp: '매월 1일 09:00 에 지난달 말일 기준 묶음을 만듭니다. 자산 현황·자산 변동 이력·폐기 자산(ISMS-P 증적)과 계약·비용이 zip 하나에 들어 있습니다.',
  exportRetention: '묶음은 만든 뒤 5년 보관하고, 지나면 지우고 그 기록을 남깁니다. 보관 중에는 고치거나 다시 만들지 않습니다.',
  exportEmpty: '아직 만든 묶음이 없습니다. 지난달 묶음은 다음 1일 09:00 에 만들어집니다.',
  exportColPeriod: '기간',
  exportColMade: '만든 시각',
  exportColFiles: '파일',
  exportColCheck: '확인값',
  exportDownload: '받기',
  exportOrigin: { SCHEDULE: '자동', CATCH_UP: '보정', MANUAL: '수동' } as Record<string, string>,
  exportFileRows: (name: string, rows: number) => `${name} ${rows}행`,
  exportManualTitle: '지난 달 묶음 만들기',
  exportManualHelp: '아직 묶음이 없는 지난 달만 고를 수 있습니다. 이미 있는 달은 다시 만들지 않습니다.',
  exportManualNone: '지난 12개월은 모두 묶음이 있습니다.',
  exportManualRun: '만들기',
  exportFailed: '처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
  exportSource: { ui: '화면', csv: 'CSV', api: 'API', system: '시스템' } as Record<string, string>,
  exportYes: '예',
  exportNo: '아니오',
  exportSystemActor: '시스템',
  exportUnknownActor: '알 수 없음',
  exportReadyTitle: (period: string) => `${period} 월간 내보내기를 만들었습니다`,
  exportReadyBody: (period: string, files: number) => `${period} 말일 기준 묶음(파일 ${files}개)을 만들었습니다. 내보내기 화면에서 받습니다.`,
  exportFailTitle: (period: string) => `${period} 월간 내보내기를 만들지 못했습니다`,
  exportFailBody: (period: string) => `${period} 묶음을 만들지 못했습니다. 매일 10:00 보정이 다시 시도합니다. 계속 실패하면 서버 기록을 확인하십시오.`,
} as const
