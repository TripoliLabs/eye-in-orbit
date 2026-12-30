import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const page = (path: string) => resolve(import.meta.dirname, path, 'index.html');

export default defineConfig({
  base: './', // every link is relative, so the site works at any address
  build: { rollupOptions: { input: { en: page('.'), ar: page('ar'), map: page('map'), 'ar-map': page('ar/map') } } },
});
