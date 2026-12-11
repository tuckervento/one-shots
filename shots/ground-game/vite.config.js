import { defineConfig } from 'vite';

// The shot is served from /one-shots/ground-game/, not /, so every asset URL
// in the build must be relative (see the repo README, "Built" shots).
export default defineConfig({
  base: './',
});
