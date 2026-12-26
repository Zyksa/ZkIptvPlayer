// Values live in src/styles/tokens.css, with their measured contrast.
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        well: token('well'),
        ground: token('ground'),
        panel: token('panel'),
        raised: token('raised'),
        lift: token('lift'),
        ink: token('ink'),
        muted: token('muted'),
        faint: token('faint'),
        'on-light': token('on-light'),
        line: token('line'),
        edge: token('edge'),
        mark: token('mark'),
        danger: token('danger'),
        'danger-fill': token('danger-fill'),
        warn: token('warn'),
        ok: token('ok'),
        // Previous interface only, removed with it.
        obsidian: {
          950: '#090b10',
          900: '#0f1219',
          850: '#141824',
          800: '#1a202c',
          750: '#212938',
          700: '#2a3447',
        },
        brand: {
          50: '#f0f9ff',
          100: '#e0f2fe',
          400: '#38bdf8',
          500: '#0ea5e9',
          600: '#0284c7',
          700: '#0369a1',
          accent: '#38bdf8',
        }
      },
      // The full side column appears from here. `sm` (640px) is where the tab bar becomes a rail.
      // Do not combine with md, lg or xl on one property: this one is emitted last.
      screens: { wide: '1100px' },
      fontSize: {
        caption: ['var(--text-caption)', { lineHeight: '1.4' }],
        body: ['var(--text-body)', { lineHeight: '1.5' }],
        lead: ['var(--text-lead)', { lineHeight: '1.4' }],
        title: ['var(--text-title)', { lineHeight: '1.3' }],
        display: ['var(--text-display)', { lineHeight: '1.2' }],
      },
      borderRadius: {
        control: 'var(--radius-control)',
        panel: 'var(--radius-panel)',
      },
      spacing: {
        titlebar: 'var(--titlebar-height)',
        topbar: 'var(--topbar-height)',
        toolbar: 'var(--toolbar-height)',
        tabbar: 'var(--tabbar-height)',
        sidebar: 'var(--sidebar-width)',
        rail: 'var(--rail-width)',
        'inset-top': 'var(--inset-top)',
        'inset-bottom': 'var(--inset-bottom)',
      },
      zIndex: {
        bar: 'var(--z-bar)',
        dialog: 'var(--z-dialog)',
        toast: 'var(--z-toast)',
        titlebar: 'var(--z-titlebar)',
      },
      transitionDuration: {
        fast: 'var(--time-fast)',
        base: 'var(--time-base)',
      },
      transitionTimingFunction: { settle: 'var(--ease-settle)' },
      fontFamily: {
        ui: ['var(--font-ui)'],
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'Monaco', 'monospace'],
      },
      animation: {
        'fade-in': 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        'slide-up': 'slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        'pulse-subtle': 'pulseSubtle 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'shimmer': 'shimmer 1.8s infinite linear',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'scale(0.995)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        pulseSubtle: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.6' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        }
      }
    },
  },
  plugins: [],
}
