import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH ?? "/",
  // which build an error report came from: the commit Vercel built, or "local"
  define: { __BUILD__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7)) },
  build: { target: "es2022", rollupOptions: { input: { main: "index.html", deploy: "deploy.html" } } },
});
