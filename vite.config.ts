import { defineConfig, type PluginOption } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  // Web: absolute paths so nested routes like /d/:codice load their scripts. Electron loads files from disk and needs relative paths.
  base: mode === "electron" ? "./" : "/",
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  // The preview resolves plugin types through a separate Vite installation.
  // Normalize only this boundary; both installations use the Vite 5 plugin API.
  plugins: [react(), ...(mode === "development" ? [componentTagger()] : [])] as unknown as PluginOption[],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));
