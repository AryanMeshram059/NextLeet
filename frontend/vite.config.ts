import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    // During development the FastAPI server (python main.py serve) answers /api.
    // API_PORT picks another backend port (e.g. when 8000 is taken).
    proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8000}` },
  },
  build: {
    // FastAPI serves this folder (see server.py).
    outDir: "dist",
  },
})
