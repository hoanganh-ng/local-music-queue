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
        bindings: {
          GOOGLE_CLIENT_SECRET: "fake-google-secret-for-tests-only",
          SESSION_KEY: "fake-session-key-for-tests-only",
        },
      },
    }),
  ],
  test: { name: "cloud", include: ["test/**/*.test.ts"] },
});
