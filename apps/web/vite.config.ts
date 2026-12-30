import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, "../..", "VITE_");
  const site = env.VITE_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  return {
    plugins: [react(), {
      name: 'public-site-metadata',
      transformIndexHtml() {
        if (!site) return [];
        const root = new URL('/', site).href;
        return [
          { tag: 'link', attrs: { rel: 'canonical', href: root } },
          { tag: 'meta', attrs: { property: 'og:url', content: root } },
          { tag: 'meta', attrs: { property: 'og:image', content: new URL('/promise-line-mark.png', root).href } },
        ];
      },
    }],
    envDir: '../..',
    server: { port: 5173 },
  };
});
