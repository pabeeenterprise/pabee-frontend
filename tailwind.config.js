/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: '#f7f8fa',
        panel: '#ffffff',
        'panel-soft': '#f0f3f6',
        text: '#1d252d',
        muted: '#66717d',
        faint: '#8b96a3',
        line: '#dfe4ea',
        blue: { DEFAULT: '#1f6feb', soft: '#e8f1ff' },
        green: { DEFAULT: '#148a4c', soft: '#e6f6ee' },
        amber: { DEFAULT: '#a76512', soft: '#fff2df' },
        red: { DEFAULT: '#c4362e', soft: '#fdebea' },
        ou: { bg: '#121110', surface: '#1C1A18', raised: '#26231F', line: '#3A352E', ink: '#F5F0E8', muted: '#9A9184', soft: '#C7BFB2', gold: '#E5B35C', 'gold-hover': '#D4A24B', 'on-gold': '#1A1206', success: '#5CC97B', danger: '#F0857A', warning: '#F2B33D', info: '#7FB0F0' },
      },
      // finalX (UX-05): OrderUstaad brand — warm charcoal + saffron gold, one typeface (self-hosted)
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
      },
      borderRadius: { DEFAULT: '8px' }
    },
  },
  plugins: [],
}