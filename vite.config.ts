import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://api.github.com",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** PAT を扱うため、公開するページの通信先を GitHub API だけに限る。開発時は HMR を妨げるので付けない */
const cspPlugin: Plugin = {
  name: "retraceline-csp",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: { "http-equiv": "Content-Security-Policy", content: contentSecurityPolicy },
      injectTo: "head-prepend",
    },
  ],
};

export default defineConfig({
  // GitHub Pages の公開先 https://kocya-dev-org.github.io/Retraceline/ に合わせる
  base: "/Retraceline/",
  plugins: [react(), tailwindcss(), cspPlugin],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "formal/**/*.test.ts"],
  },
});
