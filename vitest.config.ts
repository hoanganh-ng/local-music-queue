import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          exclude: [...configDefaults.exclude, "apps/cloud/**"],
          // Vitest empties style sheets. The contrast and spacing tests read the pages' own.
          css: { include: [/src\/style\//] },
        },
      },
      "apps/cloud/vitest.config.ts",
    ],
  },
});
