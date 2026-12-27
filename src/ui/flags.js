// Drapeaux dessinés : Windows n'affiche pas les emojis de drapeaux.
const svg = (body) => `<svg viewBox="0 0 30 20" aria-hidden="true">${body}</svg>`;
const bars = (a, b, c) => svg(`<path fill="${a}" d="M0 0h10v20H0z"/><path fill="${b}" d="M10 0h10v20H10z"/><path fill="${c}" d="M20 0h10v20H20z"/>`);
const rows = (a, b, c, y1, y2) => svg(`<path fill="${a}" d="M0 0h30v${y1}H0z"/><path fill="${b}" d="M0 ${y1}h30v${y2 - y1}H0z"/><path fill="${c}" d="M0 ${y2}h30v${20 - y2}H0z"/>`);
window.FLAGS = {
  en: svg('<path fill="#012169" d="M0 0h30v20H0z"/><path stroke="#fff" stroke-width="4" d="M0 0l30 20M30 0L0 20"/><path stroke="#C8102E" stroke-width="1.6" d="M0 0l30 20M30 0L0 20"/><path stroke="#fff" stroke-width="6.600" d="M15 0v20M0 10h30"/><path stroke="#C8102E" stroke-width="4" d="M15 0v20M0 10h30"/>'),
  fr: bars('#0055A4', '#fff', '#EF4135'),
  es: rows('#AA151B', '#F1BF00', '#AA151B', 5, 15),
  de: rows('#000', '#DD0000', '#FFCE00', 6.67, 13.33),
  it: bars('#009246', '#fff', '#CE2B37'),
};
