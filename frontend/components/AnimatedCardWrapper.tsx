import React from 'react';
import { useIntroReady, useSplashDone } from '@/hooks/useLauncherSettled';
import { View } from 'react-native';

function ensureCardCss() {
  if (typeof document === 'undefined' || document.getElementById('wps5-card-css')) return;
  const s = document.createElement('style');
  s.id = 'wps5-card-css';
  s.textContent = `@keyframes wps5CardIn {
    from { opacity: 0; transform: translateX(150px) scale(0.7); }
    to   { opacity: 1; transform: translateX(0) scale(1); }
  }
  @media (prefers-reduced-motion: no-preference) {
    .wps5-card-focus {
      transition-property: transform, margin-left, margin-right;
      transition-duration: 280ms;
      transition-timing-function: cubic-bezier(.25,.46,.45,.94);
    }
  }`;
  document.head.appendChild(s);
}
ensureCardCss();

interface AnimatedCardWrapperProps {
  isActive: boolean;
  cardSize?: number;
  children: React.ReactNode;
  style?: any;
  entryIndex?: number;
  syncedCard?: boolean;
}

export const AnimatedCardWrapper = React.memo(({
  isActive,
  cardSize = 106,
  children,
  style,
  entryIndex = 0,
  syncedCard = false,
}: AnimatedCardWrapperProps) => {
  const splashDone = useSplashDone();
  const introReady = useIntroReady();
  // Una tarjeta añadida por la sincronización ya ocupa espacio en la fila.
  // No repetir el retardo escalonado de la entrada en una fila visible.
  const animateEntry = React.useRef(!syncedCard || !introReady);
  const wasWaitingForSplashRef = React.useRef(!splashDone);

  // Chromium interpola el foco sin tres actualizaciones JS por fotograma.
  const animStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    transformOrigin: 'top center',
    transform: isActive ? 'scale(1.585)' : 'scale(1)',
    // 31px por lado para el aumento de la portada y 6px para separar el anillo.
    marginInline: (isActive ? 37 : 4) * cardSize / 106,
    overflow: isActive ? 'visible' : 'hidden',
    borderRadius: cardSize * 0.15,
  };

  const delay = (wasWaitingForSplashRef.current ? 250 : 80) + Math.min(entryIndex, 10) * 60;
  const entryStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    opacity: introReady ? undefined : 0,
    animation: introReady && animateEntry.current
      ? `wps5CardIn 700ms cubic-bezier(0.16,1,0.3,1) ${delay}ms both` : undefined,
  };

  return (
    <View style={style}>
      <div style={entryStyle}>
        <div className="wps5-card-focus" style={animStyle}>{children}</div>
      </div>
    </View>
  );
});

AnimatedCardWrapper.displayName = 'AnimatedCardWrapper';

export default AnimatedCardWrapper;
