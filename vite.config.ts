import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const htmlPages = [
  'index.html',
  'explore.html',
  'icons.html',
  'fonts.html',
  'colors.html',
  'open-source.html',
  'favorites.html',
  'about.html',
  'privacy.html',
  'terms.html',
  'cookies.html',
  'licenses.html',
  'sso-callback.html',
  '404.html',
];

const rollupInputs = Object.fromEntries(
  htmlPages.map((page) => [
    page.replace(/\.html$/, ''),
    path.resolve(import.meta.dirname, page),
  ]),
);

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build' as const,
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      sourcemap: false,
      minify: true,
      rollupOptions: {
        input: rollupInputs,
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
    },
  };
});
