// finalX (OU-13): never show "Failed to fetch" or other browser text to customers or staff.
export function friendlyError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'No internet connection. Check your data or Wi-Fi and try again.';
  }
  if (/failed to fetch|networkerror|load failed|network request failed|err_network/i.test(msg)) {
    return "Couldn't reach OrderUstaad. Check your internet and try again.";
  }
  if (/timeout|aborted/i.test(msg)) return 'This is taking too long. Please try again.';
  if (!msg || /^\s*(TypeError|SyntaxError)/.test(msg) || msg.length > 140) return fallback;
  return msg;
}
