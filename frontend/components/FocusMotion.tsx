import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Platform, Text, TouchableOpacity, View } from 'react-native';

export type Direction = 'left' | 'right' | 'up' | 'down';

export function travelDirection(delta: number, columns: number): Direction {
  return Math.abs(delta) >= columns ? (delta < 0 ? 'up' : 'down') : (delta < 0 ? 'left' : 'right');
}

export function useTravel(index: number, columns = 1): Direction {
  const previous = useRef(index);
  const direction = useRef<Direction>(columns === Infinity ? 'right' : 'down');
  const delta = index - previous.current;
  const next = delta === 0 ? direction.current : travelDirection(delta, columns);
  useLayoutEffect(() => {
    previous.current = index;
    direction.current = next;
  }, [index, next]);
  return next;
}

if (typeof document !== 'undefined' && !document.getElementById('wps-motion')) {
  const style = document.createElement('style');
  style.id = 'wps-motion';
  style.textContent = `
    @keyframes wpsDismiss { from { opacity:1 } to { opacity:0 } }
    @keyframes wpsDim { from { opacity:0 } to { opacity:1 } }
    @keyframes wpsPanel { from { opacity:0; transform:translateX(12px) scale(.97) } to { opacity:1; transform:none } }
    @keyframes wpsRow { from { opacity:0; transform:translateY(6px) } to { opacity:1; transform:none } }
    @keyframes wpsSweepY { from { transform: translateY(-110%) } to { transform: translateY(110%) } }
    @keyframes wpsSweep { from { transform: translateX(-108%) } to { transform: translateX(108%) } }
    @keyframes wpsIdleGlint {
      0% { transform:translate3d(-25%,-25%,0); opacity:0 }
      9%, 39% { opacity:1 }
      48%, 100% { transform:translate3d(25%,25%,0); opacity:0 }
    }
    .wps-idle-glint {
      position:absolute; inset:-100%; pointer-events:none; opacity:0;
      background:linear-gradient(to bottom right, transparent 42%, #def1 46%, #f4faff30 50%, #def1 54%, transparent 58%);
      animation:wpsIdleGlint 4.8s ease-in-out 950ms infinite;
    }
    @keyframes wpsHighlight { from { opacity:0; transform:scale(.985) } to { opacity:1; transform:none } }
    @media (prefers-reduced-motion: reduce) {
      [style*=wpsRow], [style*=wpsPanel] { animation:none !important; transition:none !important }
      .wps-motion, .wps-motion * { animation:none !important; transition:none !important }
      .wps-idle-glint, .wps-travel { display:none }
    }`;
  document.head.appendChild(style);
}

export const panelMotion = { animation: 'wpsPanel 220ms cubic-bezier(.16,1,.3,1) both', transformOrigin: 'left center' } as const;
export const rowMotion = (index: number) => ({
  animation: 'wpsRow 180ms cubic-bezier(.16,1,.3,1) ' + Math.min(index, 7) * 16 + 'ms both',
  transition: 'background-color 150ms linear, color 150ms linear',
});

// The containing box clips the translated gradient to the focused surface.
export function IdleShimmer() {
  return Platform.OS === 'web' ? <div className="wps-idle-glint" aria-hidden /> : null;
}

export function Sweep({ direction, outline = false, radius = 4, idle = true }: { direction: Direction; outline?: boolean; radius?: number | string; idle?: boolean }) {
  if (Platform.OS !== 'web') return null;
  const vertical = direction === 'up' || direction === 'down';
  return <div className="wps-motion" aria-hidden style={{
    position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: radius, pointerEvents: 'none',
    zIndex: 15, animation: 'wpsHighlight 150ms ease-out both',
  }}>
    {outline && <div style={{ position: 'absolute', inset: 0, borderRadius: 'inherit', padding: 'max(1px,min(.15625vw,.278vh))',
      background: 'linear-gradient(125deg,#636e7c,#bac7de 35%,#d2adbd 64%,#747e91)',
      WebkitMaskImage: 'linear-gradient(white,white),linear-gradient(white,white)',
      WebkitMaskClip: 'content-box,border-box', WebkitMaskComposite: 'xor',
    }} />}
      {idle && <IdleShimmer />}
      <div className="wps-travel" style={{ position: 'absolute', inset: 0,
        background: 'linear-gradient(' + (vertical ? '175deg' : '110deg') + ',transparent 10%,#fff2 50%,transparent 90%)',
        animation: (vertical ? 'wpsSweepY' : 'wpsSweep') + ' 540ms cubic-bezier(.22,.65,.32,1) both',
        animationDirection: direction === 'left' || direction === 'up' ? 'reverse' : 'normal',
      }} />
  </div>;
}

// Keep the last committed menu visible during its exit, with input disabled.
export function MenuPresence({ children }: { children: React.ReactNode }) {
  const [previous, setPrevious] = React.useState<React.ReactNode>(null);
  useLayoutEffect(() => {
    if (children) {
      setPrevious(children);
      return;
    }
    if (!previous) return;
    const timeout = setTimeout(() => setPrevious(null), 145);
    return () => clearTimeout(timeout);
  }, [children, previous]);
  if (!children && !previous) return null;
  return <div className="wps-motion" inert={!children} style={{
    position: 'absolute', inset: 0, zIndex: 9999,
    pointerEvents: 'none',
    animation: children ? 'wpsDim 150ms ease-out both' : 'wpsDismiss 140ms ease-in both',
  }}>{children || previous}</div>;
}

export const gamePanel = { width: 540, row: 73, padding: 4, maxRows: 10 };
type Item = {
  label: string; press?: () => void; checked?: boolean; danger?: boolean;
  icon?: React.ReactNode; detail?: React.ReactNode;
};
export function OptionPanel({ items, index, scale, title, compact = false, profile = false }: {
  items: Item[]; index: number; scale: number; title?: string; compact?: boolean; profile?: boolean;
}) {
  const direction = useTravel(index);
  const px = (n: number) => Math.round(scale * n);
  const panel = useRef<HTMLDivElement>(null);
  const scrollable = items.length > gamePanel.maxRows;
  useLayoutEffect(() => {
    if (scrollable) panel.current?.querySelector('[aria-current=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, [index, scrollable]);
  return (
    <div ref={panel} className="wps-motion" style={{ ...panelMotion, width: px(profile ? 652 : compact ? 416 : gamePanel.width),
      display: 'flex', flexDirection: 'column', alignItems: 'stretch',
      ...(scrollable && { overflowY: 'auto', maxHeight: px(gamePanel.row) * gamePanel.maxRows + 2 * px(gamePanel.padding) }),
      pointerEvents: 'auto', boxSizing: 'border-box', padding: px(gamePanel.padding), borderRadius: px(profile ? 16 : 4),
      background: 'linear-gradient(115deg,#24272c,#17191d)', boxShadow: '0 12px 38px #0003' }}>
      {title && <Text numberOfLines={profile ? 1 : undefined} style={{ color: profile ? '#bbb' : '#eee', fontFamily: 'SSTLight',
        fontSize: px(profile ? 28 : 26), padding: px(22), ...(profile && { paddingHorizontal: px(28) }) }}>{title}</Text>}
      {items.map((item, i) => (
        <TouchableOpacity key={i} accessibilityRole="button" aria-current={i === index}
          activeOpacity={.75} onPress={item.press} style={[rowMotion(i) as any, {
            width: '100%', flexShrink: 0, position: 'relative',
            height: px(profile ? 98 : gamePanel.row), justifyContent: 'center', paddingHorizontal: px(26),
            backgroundColor: i === index ? '#ffffff06' : 'transparent',
          }]}>
          {i === index && <Sweep direction={direction} outline />}
          {profile && i > 0 && i !== index && i !== index + 1 && (
            <div style={{ position: 'absolute', left: px(96), right: px(26), top: 0, height: 1, background: '#ffffff12' }} />
          )}
          <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center' }}>
            {item.icon && <View style={{ width: px(44), marginRight: px(26), alignItems: 'center' }}>{item.icon}</View>}
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1, minWidth: 0, color: item.danger ? '#ffaaa5' : '#fafafa',
              fontFamily: 'SSTRg', fontSize: px(30) }}>{item.label}</Text>
            {item.checked && <Text style={{ color: '#fff', fontSize: px(25) }}>{'\u2713'}</Text>}
            {item.detail}
          </View>
        </TouchableOpacity>
      ))}
    </div>
  );
}

// ─── SpinningBorder Component (adapted for square/library cards) ──────────────
// Web-only: conic-gradient spinning halo.
// Placed INSIDE the card's TouchableOpacity so it inherits transforms.
//
// Los keyframes se inyectan UNA sola vez para toda la app. Antes se creaba un
// <style> por tarjeta con 2 @keyframes únicos, de modo que cada cambio de
// foco montaba y desmontaba ese <style> y obligaba al navegador a reparsear
// la hoja de estilos (keyframes + conic-gradient) entero.
const LIB_SPIN_STYLE_ID = 'wps5-library-spin-styles';

const LIB_SPIN_CSS = `
  /* --- SPINNING HALO ANIMATION --- */
  @keyframes lib-spin-border {
    0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
    100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
  }
  .lib-spinning-inner {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 250%;
    height: 250%;
    will-change: transform;
    animation: lib-spin-border 9.8s linear infinite;
    background: conic-gradient(
      from 0deg,
      rgba(255, 255, 255, 0.10) 0%,
      var(--wps-accent, rgba(255, 255, 255, 0.79)) 28%,
      var(--wps-accent-glow, rgba(180, 210, 255, 0.86)) 33%,
      rgba(220, 235, 255, 0.95) 48%,
      rgba(255, 255, 255, 1.0)  50%,
      var(--wps-accent, rgba(223, 248, 182, 0.95)) 52%,
      var(--wps-accent-glow, rgba(180, 210, 255, 0.88)) 57%,
      rgba(255, 255, 255, 0.75) 62%,
      rgba(255, 255, 255, 0.10) 100%
    );
    border-radius: 50%;
  }
  @media (prefers-reduced-motion: reduce) {
    .lib-spinning-inner { animation: none; }
  }

`;

export const SpinningBorder = ({ wide = false }: { wide?: boolean }) => {
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (document.getElementById(LIB_SPIN_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = LIB_SPIN_STYLE_ID;
    style.textContent = LIB_SPIN_CSS;
    document.head.appendChild(style);
  }, []);

  if (Platform.OS !== 'web') return null;

  // Keep only the rotating halo in phase across cards.
  const now = Date.now();
  const haloDelay = `-${(now % 9800) / 1000}s`;

  return (
    <>
      {/* LAYER 1: Spinning halo behind the card */}
      <View
        style={{
          position: 'absolute',
          top: -5,
          left: -5,
          right: -5,
          bottom: -5,
          borderRadius: 10,
          zIndex: -1,
          overflow: 'hidden',
        } as any}
        pointerEvents="none"
      >
        {/* @ts-ignore */}
        <div className="lib-spinning-inner" style={{ animationDelay: haloDelay, ...(wide ? {width: "120%",height:"auto",aspectRatio:"1"} : {}) }} />
      </View>

    </>
  );
};
