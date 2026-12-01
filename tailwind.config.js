/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // 600 and up are one step darker than Tailwind's blue so that white text on
        // brand buttons and brand-coloured links on white meet WCAG 1.4.6 AAA (7:1).
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#3b82f6',
          600: '#1e40af',
          700: '#1e3a8a',
          800: '#172554',
          900: '#172554',
        },
        surface: {
          900: '#0f1117',
          800: '#1a1d27',
          700: '#252836',
          600: '#2f3347',
        },
      },
    },
  },
  plugins: [],
}
