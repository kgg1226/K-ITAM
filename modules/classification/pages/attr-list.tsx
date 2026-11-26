// 분류를 고르는 것은 폼 이동으로 처리한다. 고르기만 하는 화면에 자바스크립트를 들이지 않는다.
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteClassification, canManageClassification } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { dismissedGuidesOf } from '@/core/app/settings/prefs'
import { ScreenGuide } from '@/core/ui/screen-guide'
import { PageHead } from '@/core/ui/page-head'
import { getAttrTemplatePanel, listAttrDefs, listClassTree } from '../service'
import type { AttrDefDto, AttrTemplatePanelDto, ClassNodeDto } from '../dto'
import { ko } from '../locales/ko'
import { AttrEditor } from './attr-editor'
import { AttrTemplatePanel } from './attr-templates'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function flatten(nodes: ClassNodeDto[], depth = 0): { node: ClassNodeDto; depth: number }[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flatten(n.children, depth + 1)])
}

export default async function AttrListPage(props: {
  searchParams: Promise<{ classId?: string }>
}) {
  const ctx = await requireCtx()
  const raw = (await props.searchParams).classId
  // 북마크나 뒤로가기로 지워진 분류가 올 수 있다. 화면이 죽지 않게 여기서 떨어뜨린다.
  const classId = raw && UUID.test(raw) ? raw : null

  const [tree, dismissed] = await Promise.all([listClassTree(ctx), dismissedGuidesOf(ctx)])
  const rows = flatten(tree)
  let defs: AttrDefDto[] = []
  let gone = Boolean(raw) && !classId

  if (classId) {
    try {
      defs = await listAttrDefs(ctx, classId)
    } catch (e) {
      if (!(e instanceof NotFound)) throw e
      gone = true
    }
  }

  const canManage = canManageClassification(ctx)
  // 속성 정의 지우기는 `classification` 삭제다(05-questions U3-9)
  const canDelete = canDeleteClassification(ctx)
  const picked = Boolean(classId) && !gone
  // 기본 속성 템플릿 — 수정 권한이 있을 때만 단추와 패널이 있다(03-flows 23 "권한")
  const panel: AttrTemplatePanelDto | null = canManage && picked && classId ? await getAttrTemplatePanel(ctx, classId) : null

  return (
    <section className="attr-def">
      <PageHead title={ko.attrTitle} desc={ko.attrHelp}>
        {/* 닫아 둔 안내는 머리의 "사용 안내" 단추로 다시 연다. 일반 설정의 "모두 다시 보기" 가 목록을 비운다(rulebook 04-ui). */}
        <ScreenGuide
          guideKey="attributes"
          title={ko.attrGuideTitle}
          steps={[...ko.attrGuideSteps]}
          dismissed={dismissed.includes('attributes')}
        />
      </PageHead>

      <form className="attr-def__pick" method="get">
        <div>
          <label htmlFor="classId">{ko.colClass}</label>
          <select id="classId" name="classId" defaultValue={classId ?? ''}>
            <option value="">{ko.attrPickClass}</option>
            {rows.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {' '.repeat(depth * 2)}{node.name} ({node.code})
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn">{ko.attrLoad}</button>
      </form>

      {gone && <p className="attr-def__error" role="alert">{ko.attrClassGone}</p>}

      {!picked ? (
        !gone && <p className="attr-def__empty">{ko.attrPickClass}</p>
      ) : (
        <>
          {defs.length === 0 ? (
            <div className="attr-def__empty attr-def__empty--box">
              <p>{panel ? ko.attrEmptyTemplate : ko.attrEmpty}</p>
              {panel && <AttrTemplatePanel panel={panel} empty />}
            </div>
          ) : (
            <>
            {panel && <div className="attr-def__tools"><AttrTemplatePanel panel={panel} empty={false} /></div>}
            <div className="attr-def__scroll">
              <table className="attr-def__table">
                <thead>
                  <tr>
                    <th>{ko.colKey}</th>
                    <th>{ko.colLabel}</th>
                    <th>{ko.colAttrType}</th>
                    <th>{ko.colRequired}</th>
                    <th>{ko.colOrder}</th>
                    <th>{ko.colSource}</th>
                    {canManage && <th className="attr-def__actions" aria-label={ko.actions} />}
                  </tr>
                </thead>
                <tbody>
                  {defs.map((d) => (
                    <tr key={d.id}>
                      <td className="attr-def__key">{d.key}</td>
                      <td>{d.label}</td>
                      <td>
                        {d.type}
                        {d.type === 'select' && d.options ? ` (${d.options.join(' · ')})` : ''}
                      </td>
                      <td>{d.required ? ko.required : ''}</td>
                      <td className="attr-def__num">{d.order}</td>
                      <td>{d.inherited ? <span className="tag">{ko.inherited}</span> : ''}</td>
                      {canManage && (
                        <td className="attr-def__actions">
                          {d.inherited || !canDelete ? null : <AttrEditor mode="remove" def={d} />}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}

          {canManage && classId && <AttrEditor mode="add" classId={classId} />}
        </>
      )}
    </section>
  )
}
