import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", exclude: [...configDefaults.exclude, "apps/cloud/**"] } },
      "apps/cloud/vitest.config.ts",
    ],
  },
});
