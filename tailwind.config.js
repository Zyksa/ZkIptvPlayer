// Values live in src/styles/tokens.css, with their measured contrast.
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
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
      },
    },
  },
  plugins: [],
}
