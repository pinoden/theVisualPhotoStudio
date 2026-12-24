import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // The browser tests live on a day of their own, the same in every run (e2e/clock.cjs): none may read the real date.
  {
    files: ["e2e/*.spec.ts", "e2e/helpers.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: "Use now() from ./helpers: the tests have a clock of their own (e2e/clock.cjs)." },
      ],
    },
  },
  {
    files: ["e2e/*.spec.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "@playwright/test", importNames: ["test"], message: "Take test from ./test: its pages are on the tests' clock." }] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Output of the browser tests:
    ".next-e2e/**",
    ".next-e2e-*/**",
    "test-results/**",
    "test-results-*/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
