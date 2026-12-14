import { useState, useRef, useEffect, useCallback } from 'react';

export function useTapToConfirm(timeoutMs = 3000) {
  const [armedId, setArmedId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setArmedId(null);
  }, []);

  useEffect(() => clear, [clear]);

  const confirm = useCallback(
    (id: string, onConfirmed: () => void) => {
      if (armedId === id) {
        clear();
        onConfirmed();
        return;
      }
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      setArmedId(id);
      timerRef.current = window.setTimeout(() => {
        setArmedId((curr) => (curr === id ? null : curr));
        timerRef.current = null;
      }, timeoutMs);
    },
    [armedId, clear, timeoutMs]
  );

  return {
    armedId,
    isArmed: (id: string) => armedId === id,
    confirm,
    clear,
  };
}