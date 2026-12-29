// @ts-check
import { defineConfig } from 'astro/config';

// Fully static build. The Cloudflare Worker in ./worker serves the output in ./dist and adds the
// dynamic pieces (MCP, search, Markdown negotiation); Astro itself needs no adapter.
export default defineConfig({
  site: 'https://openctrl.tools',
  output: 'static',
  build: {
    format: 'directory',
    inlineStylesheets: 'auto',
  },
  // Keep the illustration masks as cached files instead of base64 in the stylesheet every page loads.
  vite: { build: { assetsInlineLimit: 0 } },
  devToolbar: { enabled: false },
});
