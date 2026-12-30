import { Asset } from 'expo-asset';
import React, { useEffect, useRef, useState } from 'react';

export const BG_SLIDE_PX = 44;
const css = `
  @property --wps5-radius {
    syntax: "<percentage>";
    inherits: false;
    initial-value: 0%;
  }
  .wps5-bg {
    position: absolute;
    top: 0;
    left: -${BG_SLIDE_PX}px;
    width: calc(100% + ${2 * BG_SLIDE_PX}px);
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }
  .wps5-bg-in, .wps5-bg-out {
    animation: wps5-reveal 750ms cubic-bezier(.25,.8,.25,1) both;
  }
  .wps5-bg-out { animation-name: wps5-leave; }
  .wps5-bg-in {
    mask-image: radial-gradient(circle farthest-corner at var(--origin) 50%,
      black max(0%, calc(var(--wps5-radius) - 40%)), transparent var(--wps5-radius));
  }
  @keyframes wps5-reveal {
    from { --wps5-radius: 0%; transform: translateX(var(--slide)); opacity: 0; }
    4% { opacity: 1; }
    to { --wps5-radius: 140%; transform: translateX(0); opacity: 1; }
  }
  @keyframes wps5-leave {
    from { transform: translateX(0); }
    to { transform: translateX(calc(-1 * var(--slide))); }
  }
  @media (prefers-reduced-motion: reduce) {
    .wps5-bg-in, .wps5-bg-out { animation-duration: 1ms; }
  }
`;

type Props = {
  source: string | number | { uri?: string } | null | undefined;
  index: number;
  inverted: boolean;
};
type Frame = { id: number; uri: string; index: number };
type Layers = { current?: Frame; previous?: Frame; pending?: Frame; direction: number };

function resolveUri(source: Props['source']) {
  if (typeof source === 'string') return source;
  if (typeof source !== 'number') return source?.uri;
  try { return Asset.fromModule(source).uri; } catch { return undefined; }
}

export function CarouselBackground({ source, index, inverted }: Props) {
  const uri = resolveUri(source);
  const sequence = useRef(0);
  const [layers, setLayers] = useState<Layers>({ direction: 1 });
  const { current, previous, pending, direction } = layers;

  useEffect(() => {
    const id = ++sequence.current;
    if (!uri || uri === current?.uri) {
      setLayers(old => old.pending ? { ...old, pending: undefined } : old);
      return;
    }
    const timer = setTimeout(() => {
      setLayers(old => ({ ...old, pending: { id, uri, index } }));
    }, current ? 100 : 0);
    return () => clearTimeout(timer);
  }, [uri, index, current]);

  // Se revela el mismo elemento que se decodificó. Una descarga lenta o fallida
  // nunca retira el fondo visible ni consume la duración de la animación.
  const reveal = async (frame: Frame, image: HTMLImageElement) => {
    try { await image.decode?.(); } catch { if (!image.naturalWidth) return; }
    if (sequence.current !== frame.id) return;
    setLayers(old => {
      if (old.pending !== frame) return old;
      const backwards = old.current && frame.index < old.current.index;
      return {
        previous: old.current,
        current: frame,
        direction: (backwards ? -1 : 1) * (inverted ? -1 : 1),
      };
    });
  };

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      <style>{css}</style>
      {[previous, current, pending].map(frame => {
        if (!frame) return null;
        const incoming = frame === current && !!previous;
        const animation = incoming ? 'wps5-bg-in' : frame === previous ? 'wps5-bg-out' : '';
        return (
          <img
            key={frame.id}
            alt=""
            src={frame.uri}
            className={`wps5-bg ${animation}`}
            style={{
              visibility: frame === pending ? 'hidden' : 'visible',
              '--slide': `${direction * BG_SLIDE_PX}px`,
              '--origin': direction > 0 ? `calc(100% - ${BG_SLIDE_PX}px)` : `${BG_SLIDE_PX}px`,
            } as React.CSSProperties}
            onLoad={frame === pending ? event => void reveal(frame, event.currentTarget) : undefined}
            onAnimationEnd={incoming ? () => setLayers(old =>
              old.current === frame ? { ...old, previous: undefined } : old
            ) : undefined}
          />
        );
      })}
    </div>
  );
}
