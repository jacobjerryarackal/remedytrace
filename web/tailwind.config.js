/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Geist Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: '#F7F6F3',
        surface: '#FFFFFF',
        surfaceSubtle: '#F2F1ED',
        ink: '#18181B',
        inkMuted: '#52525B',
        inkSubtle: '#71717A',
        borderHairline: '#E4E4E7',
        borderStrong: '#D4D4D8',
        accent: '#1D4ED8',
        accentHover: '#1E40AF',
        accentSoft: '#EFF6FF',
        warnBg: '#FFFBEB',
        warnBorder: '#FCD34D',
        warnText: '#92400E',
        critBg: '#FEF2F2',
        critBorder: '#FCA5A5',
        critText: '#B91C1C',
        okBg: '#ECFDF5',
        okBorder: '#6EE7B7',
        okText: '#047857',
      },
    },
  },
  plugins: [],
};
