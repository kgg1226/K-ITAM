import type { ReactNode } from 'react'
import type { Ctx } from '@/core/domain/auth/ctx'
import { panelsOf, type Panel, type PanelPlace } from '@/core/slots'
import { errFields, log } from '@/core/infra/log'
import { common } from '@/core/locales/ko'

/** 조각 하나를 그린 결과. 실패하면 그 자리만 비운다. */
export type PanelResult = { ok: true; node: ReactNode } | { ok: false }

/**
 * 조각들을 불러 그린다. **하나가 실패해도 나머지와 화면은 그대로다**(05-questions U2-1) —
 * 실패한 조각은 그 자리에 "불러오지 못했습니다" 만 둔다. 로그에는 자리와 순서만 남긴다(절대 규칙 9).
 */
export async function loadPanels(
  list: readonly Pick<Panel, 'place' | 'order' | 'load'>[],
  props: { ctx: Ctx; locale: string; subjectId?: string },
): Promise<PanelResult[]> {
  return Promise.all(
    list.map(async (p): Promise<PanelResult> => {
      try {
        const { default: Render } = await p.load()
        // 서버 컴포넌트를 함수로 불러 기다린다 — 데이터를 읽다 난 오류를 여기서 잡는다.
        return { ok: true, node: await Render(props) }
      } catch (e) {
        log.warn({ place: p.place, order: p.order, ...errFields(e) }, '화면 조각을 그리지 못했다')
        return { ok: false }
      }
    }),
  )
}

/**
 * 그 자리에 등록된 조각을 그린다(04-architecture "모듈이 core 에 맡기는 것"). 등록된 것이 없으면 아무것도
 * 그리지 않는다 — 빈 등록으로도 화면이 그대로다. 화면은 core 만 부르고 조각을 가진 모듈을 모른다.
 */
export async function Panels({ ctx, place, locale, subjectId }: { ctx: Ctx; place: PanelPlace; locale: string; subjectId?: string }) {
  const list = panelsOf(ctx, place)
  if (list.length === 0) return null
  const done = await loadPanels(list, { ctx, locale, subjectId })
  return (
    <>
      {done.map((r, i) => (
        <div key={`${place}-${list[i]!.order}`} className="panel" data-place={place}>
          {r.ok ? r.node : <p className="panel__fail" role="status">{common.panelFailed}</p>}
        </div>
      ))}
    </>
  )
}
