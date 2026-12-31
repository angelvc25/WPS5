import { IdleShimmer } from './FocusMotion';
import React from 'react';
import { View, Platform } from 'react-native';

interface SpinningBorderConicProps {
  size: number;
}

// El CSS se inyecta una sola vez por carrusel (ver SpinningBorderStyles):
// antes cada tarjeta activa lo re-montaba al cambiar el foco, con el coste
// de re-parsear keyframes + gradientes justo durante la animación de scale.
const SPIN_CSS = `
  /* --- ANIMACIÓN 1: BORDE GIRATORIO CON BASE VISIBLE --- */
  @keyframes wc-spin-border {
    0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
    100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
  }
  
  .wc-spinning-container {
    position: absolute;

    z-index: 20;
    overflow: visible;
    pointer-events: none;
    /* contain: strict; */

    /* ─── AQUÍ OCURRE LA MAGIA DE LA MÁSCARA CUADRADA ─── */
    /* 1. Definimos dos capas de gradientes básicos como máscaras */
    -webkit-mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
    mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);

    /* 2. El primer gradiente se expande hasta el borde (border-box). 
          El segundo gradiente se queda solo en el contenido (padding-box) */
    -webkit-mask-clip: border-box, padding-box;
    mask-clip: border-box, padding-box;

    /* 3. ¡RESTAR! Le decimos que excluya la capa del padding-box (el centro).
          Nota: Webkit usa 'destination-out' y la propiedad estándar usa 'exclude' */
    -webkit-mask-composite: destination-out;
    mask-composite: exclude;

    /* 4. El grosor del anillo se define por el "border" del contenedor */
    border: 2px solid transparent; 
  }

  .wc-spinning-inner {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 250%;
    height: 250%;
    will-change: transform;
    animation: wc-spin-border 9.8s linear infinite;
    
    background: conic-gradient(
      from 0deg,
      rgba(255, 255, 255, 0.06) 0%,
      var(--wps-accent, rgba(255, 255, 255, 0.79)) 28%,
      var(--wps-accent-glow, rgba(180, 210, 255, 0.86)) 33%,
      rgba(220, 235, 255, 0.95) 48%,
      rgba(255, 255, 255, 1.0) 50%,
      var(--wps-accent, rgba(223, 248, 182, 0.95)) 52%,
      var(--wps-accent-glow, rgba(180, 210, 255, 0.88)) 57%,
      rgba(255, 255, 255, 0.56) 62%,
      rgba(255, 255, 255, 0.06) 100%
    );
    border-radius: 50%;
  }

  /* --- ANIMACIÓN 2: DESTELLO DIAGONAL MÁS LARGO Y SUAVE --- */
  @keyframes wpsCoverTravel {
    0% { transform: translate3d(-180%, -50%, 0) rotate(22deg); opacity: 0; }
    50% { opacity: .8; }
    100% { transform: translate3d(80%, -50%, 0) rotate(22deg); opacity: 0; }
  }
  .wps-cover-sheen {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 140%; 
    height: 420%; 
    will-change: transform;
    pointer-events: none;
    background: linear-gradient(
      to right,
      transparent 0%,
      rgba(255, 255, 255, 0.10) 15%,
      rgba(255, 255, 255, 0.30) 38%,
      rgba(255, 255, 255, 0.35) 50%, 
      rgba(255, 255, 255, 0.30) 62%,
      rgba(255, 255, 255, 0.10) 85%,
      transparent 100%
    );
    animation: wpsCoverTravel 620ms ease-in-out both;
    animation-direction: var(--cover-sweep, normal);
  }
  @media (prefers-reduced-motion: reduce) {
    .wps-cover-sheen { display: none; }
  }
`;

export const SpinningBorderStyles = React.memo(() => {
  if (Platform.OS !== 'web') return null;
  return <style>{SPIN_CSS}</style>;
});

export const SpinningBorderConic = ({ size }: SpinningBorderConicProps) => {
  if (Platform.OS !== 'web') return null;

  const radius = size * 0.15;
  const spread = size * 3 / 106;
  return (
    <>
      {/* CAPA ATRÁS: Borde Giratorio con Máscara Rectangular */}
      <div className="wc-spinning-container" style={{
        inset: -spread,
        borderRadius: radius + spread,
        borderWidth: Math.max(1, Math.round(size * 2 / 106)),
      }}>
        {/* El gradiente cónico gira aquí adentro, siendo recortado perfectamente por el padre */}
        <div className="wc-spinning-inner" />
      </div>

      {/* CAPA ADELANTE: Brillo Adaptado Amplio */}
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: radius,
          zIndex: 25,
          overflow: 'hidden',
          pointerEvents: 'none',
        } as any}
      >
        {/* @ts-ignore */}
        <div className="wps-cover-sheen" />
        <IdleShimmer />
      </View>
    </>
  );
};

export default SpinningBorderConic;
