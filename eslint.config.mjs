import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // ESLint 10 removed context.getFilename(); eslint-plugin-react's React
    // version detection still calls it. Pin the version to skip detection.
    settings: { react: { version: "19.2" } },
    // eslint-plugin-react-hooks 7.1 (the first release that allows ESLint 10)
    // starts enforcing these React Compiler rules. The app doesn't pass them
    // yet; same deferral as the eslint-config-next ignore in dependabot.yml.
    rules: {
      "react-hooks/immutability": "off",
      "react-hooks/purity": "off",
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
