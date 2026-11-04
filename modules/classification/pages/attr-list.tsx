// 분류를 고르는 것은 링크로 처리한다. 고르기만 하는 화면에 자바스크립트를 들이지 않는다.
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageClassification } from '@/core/domain/auth/policy'
import { listAttrDefs, listClassTree } from '../service'
import type { ClassNodeDto } from '../dto'
import { ko } from '../locales/ko'
import { AttrEditor } from './attr-editor'

function flatten(nodes: ClassNodeDto[], depth = 0): { node: ClassNodeDto; depth: number }[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flatten(n.children, depth + 1)])
}

export default async function AttrListPage(props: {
  searchParams: Promise<{ classId?: string }>
}) {
  const ctx = await requireCtx()
  const { classId } = await props.searchParams
  const rows = flatten(await listClassTree(ctx))
  const defs = classId ? await listAttrDefs(ctx, classId) : []
  const canManage = canManageClassification(ctx)

  return (
    <section className="attr">
      <header className="attr__head">
        <h1>{ko.attrTitle}</h1>
        <p>{ko.attrHelp}</p>
      </header>

      <form className="attr__pick" method="get">
        <label htmlFor="classId">분류</label>
        <select id="classId" name="classId" defaultValue={classId ?? ''}>
          <option value="">{ko.attrPickClass}</option>
          {rows.map(({ node, depth }) => (
            <option key={node.id} value={node.id}>
              {' '.repeat(depth * 2)}{node.name} ({node.code})
            </option>
          ))}
        </select>
        <button type="submit" className="btn">불러오기</button>
      </form>

      {!classId ? (
        <p className="attr__empty">{ko.attrPickClass}</p>
      ) : (
        <>
          {defs.length === 0 ? (
            <p className="attr__empty">{ko.attrEmpty}</p>
          ) : (
            <div className="attr__scroll">
              <table className="attr__table">
                <thead>
                  <tr>
                    <th>키</th><th>라벨</th><th>타입</th><th>필수</th><th>출처</th>
                    {canManage && <th aria-label="동작" />}
                  </tr>
                </thead>
                <tbody>
                  {defs.map((d) => (
                    <tr key={d.id}>
                      <td className="attr__key">{d.key}</td>
                      <td>{d.label}</td>
                      <td>{d.type}{d.type === 'select' && d.options ? ` (${d.options.join(' · ')})` : ''}</td>
                      <td>{d.required ? '필수' : ''}</td>
                      <td>{d.inherited ? <span className="chip">{ko.inherited}</span> : ''}</td>
                      {canManage && (
                        <td>
                          {d.inherited ? null : <AttrEditor mode="remove" defId={d.id} />}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canManage && <AttrEditor mode="add" classId={classId} />}
        </>
      )}
    </section>
  )
}
