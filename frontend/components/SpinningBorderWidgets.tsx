import { IdleShimmer } from './FocusMotion';
import React from 'react';
import { View, Platform } from 'react-native';

interface SpinningBorderWidgetsProps {
    /** Tamaño de la card sobre la que se dibuja el anillo (en px). */
    size: number;
    /**
     * Cuánto sobresale el anillo por fuera de la card, en px, en las 4
     * direcciones. Por defecto se calcula proporcional al tamaño de la card.
     */
    spread?: number;
    /** Radio de las esquinas del anillo. Por defecto proporcional a `size`. */
    borderRadius?: number;
}

export const SpinningBorderWidgets = ({ size, spread, borderRadius }: SpinningBorderWidgetsProps) => {
    if (Platform.OS !== 'web') return null;

    const resolvedSpread = spread ?? Math.max(10, Math.round(size * 0.07));
    const resolvedRadius = borderRadius ?? Math.round(size * 0.04) + 6;

    return (
        <>
            <style>{`
  @keyframes wcs-spin-border-widgets {
    0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
    100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
  }

  .wcs-spinning-container-widgets {
    position: absolute;
    top: -${resolvedSpread}px;
    left: -${resolvedSpread}px;
    right: -${resolvedSpread}px;
    bottom: -${resolvedSpread}px;
    border-radius: ${resolvedRadius}px;
    z-index: 20;
    overflow: visible;
    pointer-events: none;

    -webkit-mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
    mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
    -webkit-mask-clip: border-box, padding-box;
    mask-clip: border-box, padding-box;
    -webkit-mask-composite: destination-out;
    mask-composite: exclude;

    border: ${Math.max(1, Math.round(resolvedSpread / 2))}px solid transparent;
  }

  .wcs-spinning-inner-widgets {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 150%;
    aspect-ratio: 1;
    will-change: transform;
    animation: wcs-spin-border-widgets 9.8s linear infinite;

    background: conic-gradient(
      from 0deg,
      rgba(255, 255, 255, 0.15) 0%,
      var(--wps-accent, rgba(255, 255, 255, 0.79)) 28%,
      var(--wps-accent-glow, rgba(180, 210, 255, 0.86)) 33%,
      rgba(220, 235, 255, 0.95) 48%,
      rgba(255, 255, 255, 1.0) 50%,
      var(--wps-accent, rgba(223, 248, 182, 0.95)) 52%,
      var(--wps-accent-glow, rgba(180, 210, 255, 0.88)) 57%,
      rgba(255, 255, 255, 0.75) 62%,
      rgba(255, 255, 255, 0.15) 100%
    );
    border-radius: 50%;
  }

`}</style>

            {/* CAPA ATRÁS: Borde Giratorio con Máscara Rectangular */}
            {/* @ts-ignore */}
            <div className="wcs-spinning-container-widgets">
                <div className="wcs-spinning-inner-widgets" />
            </div>

            {/* CAPA ADELANTE: Brillo */}
            <View
                style={{
                    position: 'absolute',
                    top: -resolvedSpread,
                    left: -resolvedSpread,
                    right: -resolvedSpread,
                    bottom: -resolvedSpread,
                    borderRadius: resolvedRadius,
                    zIndex: 5,
                    overflow: 'hidden',
                } as any}
                pointerEvents="none"
            >
                {/* @ts-ignore */}
                <IdleShimmer />
            </View>
        </>
    );
};

export default SpinningBorderWidgets;