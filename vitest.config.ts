import { defineConfig } from "vitest/config";

/** Separate from vite.config.ts, whose root is the site alone. */
export default defineConfig({
  test: { include: ["{web,catalogue,tools}/**/*.test.ts"] },
});
