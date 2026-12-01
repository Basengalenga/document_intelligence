import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev server, with the same paths nginx serves in production:
//   /api/*    -> the FastAPI backend (prefix removed)
//   /output/* -> extracted files (only nginx in compose has the output volume)
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.API_URL ?? "http://localhost:8000",
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
});
