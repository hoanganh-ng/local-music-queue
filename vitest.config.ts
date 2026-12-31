import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          exclude: [...configDefaults.exclude, "apps/cloud/**"],
          // Vitest empties style sheets. The contrast test reads the colours from this one.
          css: { include: [/theme\.css/] },
        },
      },
      "apps/cloud/vitest.config.ts",
    ],
  },
});
