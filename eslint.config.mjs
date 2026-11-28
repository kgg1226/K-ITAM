import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 개발 도구 안내서(03-decisions 13-14 · 13-15) — 남의 원본을 판 고정으로 넣은 것이라 우리 규칙으로 고치지 않는다
    ".claude/**",
  ]),
]);

export default eslintConfig;
