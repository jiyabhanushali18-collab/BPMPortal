/* global process */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const TOKENS_CSS = fileURLToPath(new URL('./src/index.css', import.meta.url));
const MANIFEST_BASE = fileURLToPath(new URL('./manifest.json', import.meta.url));

/**
 * Reads the --chrome-* tokens from src/index.css so the browser address-bar
 * color and the PWA manifest colors come from the same single source as the UI.
 */
function readChromeColors() {
  const css = readFileSync(TOKENS_CSS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const scopes = { root: {}, dark: {}, light: {} };

  for (const [, selector, body] of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const sel = selector.trim();
    const scope = sel.includes('data-theme="light"') ? 'light'
      : sel.includes('data-theme="dark"') ? 'dark'
      : sel === ':root' ? 'root'
      : null;
    if (!scope) continue;
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      scopes[scope][name] = value.trim();
    }
  }

  const resolve = (name, mode) => {
    const value = scopes[mode][name] ?? scopes.root[name];
    if (!value) throw new Error(`theme-tokens: ${name} is not defined in src/index.css`);
    const ref = value.match(/^var\((--[\w-]+)\)$/);
    return ref ? resolve(ref[1], mode) : value;
  };
  const hex = (name, mode) =>
    '#' + resolve(name, mode).split(',').map((n) => Number(n).toString(16).padStart(2, '0')).join('');

  return {
    light:  hex('--chrome-light', 'light'),
    dark:   hex('--chrome-dark', 'dark'),
    splash: hex('--chrome-splash', 'light'),
  };
}

function buildManifest() {
  const colors = readChromeColors();
  const base = JSON.parse(readFileSync(MANIFEST_BASE, 'utf8'));
  return JSON.stringify({ ...base, background_color: colors.splash, theme_color: colors.light }, null, 2);
}

function themeTokens() {
  return {
    name: 'theme-tokens',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const colors = readChromeColors();
        return html
          .replaceAll('__THEME_COLOR_LIGHT__', colors.light)
          .replaceAll('__THEME_COLOR_DARK__', colors.dark);
      },
    },
    configureServer(server) {
      server.middlewares.use('/manifest.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/manifest+json');
        res.end(buildManifest());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.json', source: buildManifest() });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), themeTokens()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
