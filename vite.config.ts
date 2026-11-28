import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// base "./" so the built files also work from a GitHub Pages sub-path.
export default defineConfig({ base: "./", plugins: [preact()] });
