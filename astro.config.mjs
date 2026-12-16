import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

// The catalog and page text still come from the Python tools, which write
// plain HTML into ./public. Astro reads those pages (src/lib/legacy.ts), and
// renders them in the new design into ./dist, which is what gets deployed.
// ./static holds links to the files that ship unchanged (images, scripts).
export default defineConfig({
  site: "https://logpose.cards",
  trailingSlash: "always",
  publicDir: "./static",
  outDir: "./dist",
  build: { format: "directory" },
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
  devToolbar: { enabled: false },
});
