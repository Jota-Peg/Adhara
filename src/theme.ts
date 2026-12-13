export type Theme = 'dark' | 'light';

export function readTheme(): Theme {
  try {
    return localStorage.getItem('aae-theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#00081b' : '#f6fafd');
  try {
    localStorage.setItem('aae-theme', theme);
  } catch {
    // The theme still applies for this session.
  }
}

applyTheme(readTheme());

export const MAP_GLIDE_MS = 240;
export function reducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
