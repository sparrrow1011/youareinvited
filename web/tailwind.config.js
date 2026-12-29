/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // ── Authenticated app (dark theme) — DO NOT CHANGE ──
        primary: '#1a1a2e',
        secondary: '#16213e',
        accent: '#e94560',
        light: '#a8dadc',

        // ── Landing page light theme ──
        // Values live in CSS variables (globals.css) so `.bidden` pages can re-theme them.
        brand: 'rgb(var(--c-brand) / <alpha-value>)',
        'brand-dim': 'rgb(var(--c-brand-dim) / <alpha-value>)',
        'brand-container': 'rgb(var(--c-brand-container) / <alpha-value>)',
        'on-brand-container': 'rgb(var(--c-on-brand-container) / <alpha-value>)',
        warm: 'rgb(var(--c-warm) / <alpha-value>)',
        tertiary: 'rgb(var(--c-tertiary) / <alpha-value>)',
        'tertiary-container': 'rgb(var(--c-tertiary-container) / <alpha-value>)',
        'lp-background': 'rgb(var(--c-lp-background) / <alpha-value>)',
        'hero-ink': 'rgb(var(--c-hero-ink) / <alpha-value>)',
        'hero-ivory': 'rgb(var(--c-hero-ivory) / <alpha-value>)',
        'on-lp-background': 'rgb(var(--c-on-lp-background) / <alpha-value>)',
        'on-surface': 'rgb(var(--c-on-surface) / <alpha-value>)',
        'on-surface-variant': 'rgb(var(--c-on-surface-variant) / <alpha-value>)',
        'surface-container-lowest': 'rgb(var(--c-surface-container-lowest) / <alpha-value>)',
        'surface-container-low': 'rgb(var(--c-surface-container-low) / <alpha-value>)',
        'surface-container': 'rgb(var(--c-surface-container) / <alpha-value>)',
        'surface-container-high': 'rgb(var(--c-surface-container-high) / <alpha-value>)',
        'secondary-container': 'rgb(var(--c-secondary-container) / <alpha-value>)',
        'on-secondary-container': 'rgb(var(--c-on-secondary-container) / <alpha-value>)',
        'outline-variant': 'rgb(var(--c-outline-variant) / <alpha-value>)',
        outline: 'rgb(var(--c-outline) / <alpha-value>)',
      },
      fontFamily: {
        headline: ['var(--ff-headline)', 'Georgia', 'serif'],
        body: ['var(--ff-body)', 'system-ui', 'sans-serif'],
        label: ['var(--ff-body)', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-12px)' },
        },
        fadeUp: {
          '0%': { opacity: '0', transform: 'translateY(24px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        float: 'float 4s ease-in-out infinite',
        fadeUp: 'fadeUp 0.6s ease forwards',
      },
    },
  },
  plugins: [],
};
