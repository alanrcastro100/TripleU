import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["**/dist/**", "**/node_modules/**", "**/target/**", "**/src-tauri/gen/**", "**/*.gen.ts"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["packages/runtime/src/**/*.ts"],
    ignores: ["packages/runtime/src/**/*.test.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "window", message: "@tripleu/runtime must remain DOM-free." },
        { name: "document", message: "@tripleu/runtime must remain DOM-free." },
        { name: "performance", message: "Use TickRateManager instead of wall-clock performance." },
        { name: "setTimeout", message: "Use TimerManager / ctx.timers instead of setTimeout." },
        { name: "setInterval", message: "Use TimerManager / ctx.timers instead of setInterval." },
        { name: "requestAnimationFrame", message: "@tripleu/runtime must remain host-loop-free." },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "Math",
          property: "random",
          message: "Use createPrng / ctx.rng instead of Math.random() for determinism.",
        },
        {
          object: "Date",
          property: "now",
          message: "Use TickRateManager / ctx.time instead of Date.now() for determinism.",
        },
        {
          object: "crypto",
          property: "randomUUID",
          message: "Use deterministic monotonic IDs (dyn_*) instead of crypto.randomUUID().",
        },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    files: ["**/*.test.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
);
