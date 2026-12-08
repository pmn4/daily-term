import { defineConfig } from "astro/config";
import react from "@astrojs/react";

export default defineConfig({
  site: "https://pmn4.github.io",
  base: "/daily-term/",
  output: "static",
  integrations: [react()],
  build: {
    format: "directory",
  },
});