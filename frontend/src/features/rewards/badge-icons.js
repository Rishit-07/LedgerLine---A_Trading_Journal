/* One glyph per badge category, drawn on a 24 x 24 grid. Used by the 3D medallion and by the flat fallback. */
export const THEMES = {
  Process: { top: '#6a76f0', bottom: '#3340b8', glow: '#aab2ff', rim: '#dfe3ff' },
  Streaks: { top: '#ffb43c', bottom: '#e5580b', glow: '#ffe0a3', rim: '#fff0cf' },
  Review: { top: '#37b8a8', bottom: '#13675f', glow: '#a6efe4', rim: '#d9fbf5' },
  Community: { top: '#e56a8f', bottom: '#8f2650', glow: '#ffc2d4', rim: '#ffe3ec' },
};
export const GLYPHS = {
  // shield with a tick cut into it
  Process: { path: 'M12 2.2l8 3v6.2c0 5-3.4 8.6-8 10.4-4.6-1.8-8-5.4-8-10.4V5.2z', inlay: 'M7.6 12.2l1.7-1.7 2.1 2.1 4.2-4.2 1.7 1.7-5.9 5.9z' },
  Streaks: { path: 'M12 2c.7 3.6 5.2 5.6 5.2 10.6a5.2 5.2 0 0 1-10.4 0c0-2.1.9-3.6 2-4.7.1 1.8 1 2.8 2.1 3C10.4 8.4 10.5 5 12 2z', inlay: 'M12 12.2c1.4 1.5 2.4 2.5 2.4 4a2.4 2.4 0 0 1-4.8 0c0-1.5 1-2.5 2.4-4z' },
  Review: { path: 'M4.5 12.5h4v7.5h-4z M10 7.5h4V20h-4z M15.5 3.5h4V20h-4z', inlay: '' },
  Community: { path: 'M12 3.5a3.4 3.4 0 1 1 0 6.8 3.4 3.4 0 0 1 0-6.8z M5.2 20c0-4 3-6.6 6.8-6.6s6.8 2.6 6.8 6.6z', inlay: '' },
};
export const glyphFor = (category) => GLYPHS[category] ?? GLYPHS.Process;
export const themeFor = (category) => THEMES[category] ?? THEMES.Process;
