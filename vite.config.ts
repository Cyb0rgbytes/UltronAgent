import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Builds the chat widget page (widget.html) and copies public/embed.js into dist/,
// which the Worker serves as static assets (see "assets" in wrangler.jsonc).
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: { input: { widget: "widget.html" } }
  }
});
