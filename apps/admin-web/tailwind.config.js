/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef4ff', 100: '#dbe6fe', 500: '#3b6fe0', 600: '#2f5bc4', 700: '#264a9e' },
      },
    },
  },
  plugins: [],
};
