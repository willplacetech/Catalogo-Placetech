import daisyui from 'daisyui';

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        base: 'var(--bg-base)',
        surface: 'var(--bg-surface)',
        'surface-2': 'var(--bg-surface-2)',
        brand: 'var(--brand)',
        'brand-hover': 'var(--brand-hover)',
        primary: 'var(--text-primary)',
        secondary: 'var(--text-secondary)',
        muted: 'var(--text-muted)',
        line: 'var(--border)',
        placetech: { 50: '#F6F5F0', 100: '#EFEEE8', 500: '#F59E0B', 600: '#FBBF24', 700: '#D97706', 900: '#242321' },
        placciano: { 400: '#FBBF24', 500: '#F59E0B', 600: '#D97706' }
      }
    },
  },
  plugins: [daisyui],
  daisyui: {
    themes: [{
      placetech: {
        'primary': '#F59E0B', 'primary-content': '#111827',
        'secondary': '#E2E8F0', 'secondary-content': '#0F172A',
        'accent': '#F59E0B', 'accent-content': '#111827',
        'neutral': '#E2E8F0', 'neutral-content': '#0F172A',
        'base-100': '#F6F5F0', 'base-200': '#FFFEFA', 'base-300': '#EFEEE8', 'base-content': '#242321',
        'success': '#16A34A', 'warning': '#F59E0B', 'error': '#6B7280', 'info': '#6B7280',
        '--rounded-btn': '999px', '--rounded-box': '1rem'

      }
    }],
  },
}