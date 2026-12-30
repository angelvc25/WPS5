import React, { useEffect, useState } from 'react';
import { ReducedMotionConfig, ReduceMotion, useReducedMotion } from 'react-native-reanimated';

// Reanimated toma una instantánea al importar el módulo. Al arrancar con
// Windows, la preferencia puede cambiar después de crear la ventana.
export function DesktopMotionConfig() {
  const initial = useReducedMotion();
  const [reduced, setReduced] = useState(initial);
  useEffect(() => {
    if (!window.matchMedia) return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const refresh = () => setReduced(query.matches);
    refresh();
    query.addEventListener('change', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      query.removeEventListener('change', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  // Mantener la configuración predeterminada salvo si Windows cambió desde el arranque.
  if (reduced === initial) return null;
  return <ReducedMotionConfig mode={reduced ? ReduceMotion.Always : ReduceMotion.Never} />;
}
