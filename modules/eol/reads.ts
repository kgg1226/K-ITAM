// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
// 만료 알림(expiry, 층 3)과 증적 내보내기(evidence, 층 3)가 이것만 본다.
import type { Ctx } from '@/core/domain/auth/ctx'
import type { AssetDay } from '@/core/slots'
import { getAssetEos, listEolAssets } from './service'

/** 자산마다 보안 지원 종료일 — 즉시 내보내기 "위험 평가 자료"(evidence, 층 3 · 리뷰 R-279)가 읽는다 */
export { listEosDates } from './service'
import { ko } from './locales/ko'

export type { EolRowDto, EolSummaryDto } from './dto'

export type EolDueDto = {
  assetId: string
  assetNo: string
  name: string
  /** `Windows 11 24H2` 처럼 릴리스를 앞세운 표시. */
  osLabel: string
  /** 'YYYY-MM-DD'. 미수집이면 null — 그런 행은 여기 오지 않는다. */
  on: string | null
  verdict: 'UPGRADE' | 'REPLACE'
}

/**
 * 조치가 필요한 자산. **판정 보류는 빼고** 업그레이드·교체만 올린다 —
 * 알림은 할 일을 말해야 하고, 보류는 화면에서 등록을 유도할 일이다.
 */
export async function listEolDue(ctx: Ctx): Promise<EolDueDto[]> {
  const { rows } = await listEolAssets(ctx)
  return rows
    .filter((r) => r.verdict === 'UPGRADE' || r.verdict === 'REPLACE')
    .map((r) => ({
      assetId: r.assetId,
      assetNo: r.assetNo,
      name: r.name,
      osLabel: r.osLabel,
      on: r.eolDate,
      verdict: r.verdict as 'UPGRADE' | 'REPLACE',
    }))
}

/** 자산 상세 "라이프사이클" 축의 보안 지원 종료 ◆(core `assetDays`, 03-decisions 13-252 · 리뷰 R-190). 값이 없으면 null(그리지 않는다) */
export async function assetEosDays(ctx: Ctx, assetId: string): Promise<AssetDay[]> {
  const e = await getAssetEos(ctx, assetId)
  return [{ key: 'eos', role: 'end', label: ko.lifeEosLabel, day: e.eolDate, help: ko.lifeEosHelp }]
}
