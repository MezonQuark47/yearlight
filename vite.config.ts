import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const page = (name: string) => fileURLToPath(new URL(`web/${name}.html`, import.meta.url));

export default defineConfig({
  root: "web",
  appType: "mpa",
  // Relative paths, so the built site works from any folder of any host.
  base: "./",
  define: {
    __NETWORK__: JSON.stringify(process.env.YEARLIGHT_NETWORK ?? "testnet"),
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rolldownOptions: { input: [page("index"), page("about"), page("hospice")] },
    chunkSizeWarningLimit: 1200,
  },
});
