import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import prettierRecommended from "eslint-plugin-prettier/recommended";

export default tseslint.config(
  { ignores: ["dist", "dist-cloudflare", "src/client/dist", ".wrangler"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  prettierRecommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off"
    }
  },
  {
    files: ["*.{js,cjs,mjs}"],
    languageOptions: { globals: globals.node }
  },
  {
    files: ["*.{js,cjs}"],
    rules: { "@typescript-eslint/no-require-imports": "off" }
  }
);
