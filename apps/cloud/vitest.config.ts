import { fileURLToPath } from "node:url";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// biome-ignore lint/style/noDefaultExport: Vitest loads the default export.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [
    cloudflareTest({
      wrangler: { configPath: fileURLToPath(new URL("wrangler.jsonc", import.meta.url)) },
      miniflare: {
        bindings: { GOOGLE_CLIENT_SECRET: "unused-in-tests", SESSION_KEY: "unused-in-tests" },
      },
    }),
  ],
  test: { name: "cloud", include: ["test/**/*.test.ts"] },
});
