import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH ?? "/",
  build: { target: "es2022", rollupOptions: { input: { main: "index.html", deploy: "deploy.html" } } },
  optimizeDeps: { exclude: ["@zama-fhe/relayer-sdk"] },
});
