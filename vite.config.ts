import adapter from "@sveltejs/adapter-static";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig(async ({ command }) => ({
  plugins: [
    tailwindcss(),
    ...(await sveltekit({
      adapter: adapter({ fallback: "index.html" }),
      preprocess: vitePreprocess(),
      serviceWorker: { register: command === "build" },
    })),
  ],
}));
