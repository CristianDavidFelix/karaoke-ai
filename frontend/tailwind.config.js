/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // "Classic karaoke": the lyric wipe on a TV, readable from the couch.
      // Self-hosted through @fontsource (see src/main.tsx), so it works offline.
      fontFamily: {
        display: ['"M PLUS Rounded 1c"', 'Nunito', 'sans-serif'],
        body: ['Nunito', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      colors: {
        // accent blue: selection, focus, links, secondary actions
        brand: {
          50: '#eef3ff',
          100: '#dbe6ff',
          200: '#b9ccff',
          300: '#8eadff',
          400: '#5f8bff',
          500: '#2f6bff',
          600: '#1f55e0',
          700: '#1843b4',
          800: '#16378c',
          900: '#142f6e',
          950: '#0c1a40',
        },
        // the stage: deep navy surfaces (surface-* kept as the name components use)
        surface: {
          50: '#f4f6ff',
          100: '#e8ecfb',
          200: '#d3daf5',
          700: '#22357d',
          800: '#18286a',
          900: '#111d52',
          950: '#0b1640',
        },
        // the wipe colour: what is being sung, and the one primary action per screen
        sing: { DEFAULT: '#ffd23f', soft: '#ffe58a', deep: '#e6b400' },
        // lyric outline, also the text colour on yellow
        ink: '#0a1f8f',
        // grades, recording, the "now" cue
        cue: { DEFAULT: '#ff4d4d', soft: '#ff8a8a' },
      },
      animation: {
        float: 'float 3s ease-in-out infinite',
        shimmer: 'shimmer 2s linear infinite',
        'spin-slow': 'spin 8s linear infinite',
        'bounce-soft': 'bounce-soft 1s ease-in-out infinite',
        wave: 'wave 1.5s ease-in-out infinite',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'bounce-soft': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-5px)' },
        },
        wave: {
          '0%, 100%': { transform: 'scaleY(0.5)' },
          '50%': { transform: 'scaleY(1.5)' },
        },
      },
      backdropBlur: {
        xs: '2px',
      },
    },
  },
  plugins: [],
};
