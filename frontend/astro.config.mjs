// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// Canonical origin is optional. Set PUBLIC_SITE_URL at build time to enable the
// canonical tags and the generated sitemap; without it the site still builds.
const site = process.env.PUBLIC_SITE_URL?.trim() || undefined;

export default defineConfig({
  site,
  output: 'static',
  integrations: site ? [sitemap()] : [],
  vite: {
    plugins: [tailwindcss()],
  },
});
