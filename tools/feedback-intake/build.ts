// `intake.cjs` 를 만든다(리뷰 R-55) — `npm run build:intake`. 제보 저장소에는 이 파일 하나만 옮겨 넣는다.
// 바깥 번들러를 쓰지 않는다(06-tech-choices "의존성 허용 목록") — typescript 로 한 파일씩 옮기고, 서로 부르는 자리만 이어 붙인다.
// 테스트(tests/app/feedback-intake.test.ts)이 지금 소스로 다시 만든 글과 들어 있는 `intake.cjs` 가 같은지 본다 — 고치고 빌드를 잊으면 빨갛다.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const ROOT = join(import.meta.dirname, '..', '..')
export const OUT = join(import.meta.dirname, 'intake.cjs')

/** 옮길 소스 — 이름과 그 파일. 부르는 쪽(`require("…")`)은 경로 끝 이름으로 잇는다 */
const SOURCES: readonly [string, string][] = [
  ['report-flags', 'core/domain/report-flags.ts'],
  ['rules', 'modules/feedback/rules.ts'],
  ['intake', 'tools/feedback-intake/src/intake.ts'],
]

function transpile(file: string): string {
  const out = ts.transpileModule(readFileSync(join(ROOT, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, removeComments: true, esModuleInterop: false },
    fileName: file,
  })
  // 서로 부르는 자리 — `require("../../../core/domain/report-flags")` → `__require("report-flags")`. 다른 require 가 있으면 멈춘다
  return out.outputText.replace(/require\("([^"]+)"\)/g, (_m, spec: string) => {
    const name = spec.split('/').pop()!
    if (!SOURCES.some(([n]) => n === name)) throw new Error(`${file}: 옮길 수 없는 import "${spec}" — 바깥 라이브러리를 넣지 않는다`)
    return `__require(${JSON.stringify(name)})`
  })
}

/** 만든 글 — 파일에 쓰지 않고 돌려준다(테스트가 견준다) */
export function buildIntake(): string {
  const parts = SOURCES.map(([name, file]) => [
    `// ── ${file}`,
    `__modules[${JSON.stringify(name)}] = (() => {`,
    'const exports = {};',
    transpile(file).trim(),
    'return exports;',
    '})();',
  ].join('\n'))
  return [
    '// 만든 파일 — 손대지 않는다. K-ITAM 저장소의 tools/feedback-intake 에서 `npm run build:intake` 로 다시 만든다(리뷰 R-55).',
    '// 제보 저장소의 작업(.github/workflows/feedback-intake.yml)이 `node intake.cjs` 로 부른다. 바깥 라이브러리가 없다.',
    "'use strict';",
    'const __modules = {};',
    'const __require = (name) => __modules[name];',
    ...parts,
    'module.exports = __modules.intake;',
    'if (require.main === module) {',
    "  __modules.intake.main(process.env, (p) => require('node:fs').readFileSync(p, 'utf8')).catch((e) => {",
    "    console.error(e instanceof Error ? e.message : 'intake 실패');",
    '    process.exitCode = 1;',
    '  });',
    '}',
    '',
  ].join('\n')
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  writeFileSync(OUT, buildIntake())
  console.log(`썼다 — ${OUT}`)
}
