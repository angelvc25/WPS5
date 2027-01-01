import { useEffect, useState } from 'react';
import type { ViewStyle } from 'react-native';

// También se aplica a los modales que React Native Web monta fuera de la raíz.
if (typeof document !== 'undefined' && !document.getElementById('wps5-launcher-motion')) {
  const style = document.createElement('style');
  style.id = 'wps5-launcher-motion';
  style.textContent = `
    @media (prefers-reduced-motion: reduce) { :root { --wps5-motion-off: none; } }
    @property --wps5-roll { syntax: "<number>"; inherits: true; initial-value: 0; }
    @keyframes wps5SlideIn { from { transform: translateX(var(--wps5-slide)) } }
    @keyframes wps5SlideOut { from { opacity: 1 } to { opacity: 1; transform: translateX(calc(-1 * var(--wps5-slide))) } }
    @keyframes wps5View { from { opacity: 0; transform: scale(.96) } }
    @keyframes wps5Fade { from { opacity: 0 } }
    @keyframes wps5Welcome { from { opacity: 0; translate: 0 25px } }
    @keyframes wps5News { from { opacity: 0; translate: -20px 0 } }
    @keyframes wps5Marquee { to { transform: translateX(-300px) } }
    @keyframes wps5Reload { to { transform: rotate(360deg) } }
    @keyframes wps5Shimmer { from { transform: translateX(-100%) } to { transform: translateX(100%) } }
    @keyframes wps5Bar { to { height: var(--wps5-bar-height) } }
  `;
  document.head.appendChild(style);
}

const smooth = 'cubic-bezier(.16,1,.3,1)';

export function transition(style: ViewStyle, properties: string, ms: number, easing = 'ease-in-out') {
  const rules = properties.split(' ').map(name => `${name} ${ms}ms ${easing}`);
  return { ...style, transition: `var(--wps5-motion-off, ${rules.join(', ')})` };
}

export function animation(rule: string): ViewStyle {
  return { animation: `var(--wps5-motion-off, ${rule})` } as ViewStyle;
}

export const viewEntry = animation(`wps5View 560ms ${smooth} backwards`);

// Conservar el nodo durante la salida y cancelar su desmontaje si vuelve a abrirse.
export function usePresence(open: boolean, exitMs: number) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!open) {
      setShown(false);
      if (!mounted) return;
      const timer = setTimeout(() => setMounted(false), exitMs);
      return () => clearTimeout(timer);
    }
    if (!mounted) {
      setMounted(true);
      return;
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setShown(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [open, mounted, exitMs]);
  return { mounted: open || mounted, shown: open && shown };
}
