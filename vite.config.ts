import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Relative base so the build works at any path (GitHub Pages serves from /<repo>/).
export default defineConfig({
  base: "./",
  plugins: [react()],
  test: { environment: "node" },
});
