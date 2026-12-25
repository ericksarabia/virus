// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  integrations: [react()],
  vite: {
    server: {
      // In dev, Astro serves the UI and forwards the API/WebSockets to `wrangler dev`.
      proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
    },
  },
});
