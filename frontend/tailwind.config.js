/** @type {import('tailwindcss').Config} */
import plugin from 'tailwindcss/plugin';

/**
 * Design Token Helper
 * Wraps a CSS custom property so Tailwind's opacity modifier (e.g. bg-brand-600/30)
 * works correctly with CSS variables.
 *
 * CSS vars must be stored as comma-separated R,G,B values:
 *   --color-brand-600: 37, 99, 235;
 *
 * Usage in CSS: rgb(var(--color-brand-600))   → rgb(37, 99, 235)
 *               rgba(var(--color-brand-600), .3) → rgba(37, 99, 235, 0.3)
 */
function token(varName) {
  return ({ opacityValue }) =>
    opacityValue !== undefined
      ? `rgba(var(${varName}), ${opacityValue})`
      : `rgb(var(${varName}))`;
}

/** Builds a full 50–950 scale wired to --color-<name>-<shade> vars. */
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
function scale(name) {
  return Object.fromEntries(SHADES.map((s) => [s, token(`--color-${name}-${s}`)]));
}

/** Same as scale() but reads the raw ramp, so it never flips with the theme. */
function fixedScale(ramp) {
  return Object.fromEntries(SHADES.map((s) => [s, token(`--${ramp}-${s}`)]));
}

/**
 * Hue families defined as single ramps in index.css (--brand-50 … --brand-950).
 * Dark mode uses each ramp as-is; light mode mirrors it so the same classes
 * read correctly on paper: tint backgrounds (950) become light, tint text
 * (300) becomes dark, and solid fills (600) stay solid.
 */
const HUES = ['brand', 'accent', 'success', 'warning', 'danger', 'info', 'royal'];
const LIGHT_MIRROR = {
  50: 950, 100: 900, 200: 800, 300: 700, 400: 600, 500: 700,
  600: 600, 700: 300, 800: 200, 900: 100, 950: 50,
};
const themeMirror = plugin(({ addBase }) => {
  const dark = {};
  const light = {};
  for (const hue of HUES) {
    for (const s of SHADES) {
      dark[`--color-${hue}-${s}`]  = `var(--${hue}-${s})`;
      light[`--color-${hue}-${s}`] = `var(--${hue}-${LIGHT_MIRROR[s]})`;
    }
  }
  addBase({ ':root, [data-theme="dark"]': dark, '[data-theme="light"]': light });
});

export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],

  // Theme is driven by <html data-theme="…"> (see ThemeToggle)
  darkMode: ['selector', '[data-theme="dark"]'],

  theme: {
    // ─────────────────────────────────────────────────────────
    // COLOR TOKENS
    // Replaces (not extends) Tailwind's default palette, so ONLY these
    // families exist. Every value lives in src/index.css :root — edit there.
    // ─────────────────────────────────────────────────────────
    colors: {
      transparent: 'transparent',
      current:     'currentColor',
      inherit:     'inherit',
      black:       '#000',
      white:       token('--color-white'),
      'on-brand':  token('--color-on-brand'),

      brand:   scale('brand'),    // Sage green — links, selection, progress
      accent:  scale('accent'),   // The same family — "needs you" markers
      success: scale('success'),  // Approved / verified / online
      warning: scale('warning'),  // Pending / attention / offline
      danger:  scale('danger'),   // Errors / destructive / rejected
      info:    scale('info'),     // Informational / family census
      royal:   scale('royal'),    // Admin role
      slate:   scale('slate'),    // Neutral surfaces & text

      // Fixed in both modes — for solid colored blocks (navbar, hero)
      ink:          fixedScale('ink'),     // The menu and the key figure card
      'ink-accent': fixedScale('accent'),  // Same family, fixed
    },

    extend: {
      // ─────────────────────────────────────────────────────────
      // TYPOGRAPHY
      // ─────────────────────────────────────────────────────────
      fontFamily: {
        // Noto Sans for the interface (Noto Sans Gujarati for Gujarati text); a serif for headings and figures only,
        // through .page-title, .card-title and .figure (index.css). All are loaded in index.html.
        sans:    ['"Noto Sans"', '"Noto Sans Gujarati"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        display: ['"Source Serif 4"', '"Noto Serif Gujarati"', 'Georgia', '"Times New Roman"', 'serif'],
        // Application and family IDs only
        mono:    ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },

      // ─────────────────────────────────────────────────────────
      // CORNERS — small and few: chips and rows 5, controls 6, cards 8, dialogs 12
      // ─────────────────────────────────────────────────────────
      borderRadius: {
        'md':  '5px',
        'lg':  '6px',
        'xl':  '8px',
        '2xl': '12px',
      },

      // ─────────────────────────────────────────────────────────
      // SHADOWS — derived from tokens
      // ─────────────────────────────────────────────────────────
      boxShadow: {
        'card':   'var(--shadow-card)',
        'raised': 'var(--shadow-raised)',
        // Legacy names — now plain elevation, no colored glow
        'glow':   'var(--shadow-raised)',
        'glass':  'var(--shadow-raised)',
      },

      // ─────────────────────────────────────────────────────────
      // ANIMATIONS
      // ─────────────────────────────────────────────────────────
      animation: {
        // One easing curve; one short entrance for a page, nothing that loops
        'fade-in':      'fadeIn 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
        'slide-up':     'slideUp 0.4s cubic-bezier(0.22, 1, 0.36, 1)',
        'pulse-subtle': 'pulseSubtle 3s infinite ease-in-out',
      },
      keyframes: {
        fadeIn: {
          '0%':   { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%':   { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        pulseSubtle: {
          '0%, 100%': { opacity: '1' },
          '50%':      { opacity: '0.6' },
        },
      },
    },
  },

  plugins: [themeMirror],
};
