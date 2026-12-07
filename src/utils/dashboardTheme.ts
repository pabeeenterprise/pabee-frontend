export type DashboardTheme = 'dark' | 'light';

const STORAGE_KEY = 'ou_vendor_dashboard_theme';

export function getDashboardTheme(): DashboardTheme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveDashboardTheme(theme: DashboardTheme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore storage quota / private mode errors
  }
}