import { Platform, type ViewStyle } from 'react-native';

// El foco se hereda para que la insignia compense la escala exacta en cada fotograma.
export const controlCenterCss = `
  @property --wps5-cc-focus {
    syntax: "<number>";
    inherits: true;
    initial-value: 0;
  }
  @keyframes wps5-cc-enter {
    from { translate: 0 40px; opacity: 0; }
    63% { opacity: 1; }
    to { translate: 0 0; opacity: 1; }
  }
  @media (prefers-reduced-motion: reduce) {
    :root { --wps5-cc-motion: none; }
  }
`;

const ease = 'cubic-bezier(.33, 1, .68, 1)';
const x = 'calc(1 + .015 * var(--wps5-cc-focus))';
const y = 'calc(1 + .30 * var(--wps5-cc-focus))';
const web = Platform.OS === 'web';

export function controlCardMotion(active: boolean, expanded: boolean, delay: number) {
  const focused = active && !expanded;
  if (!web) {
    return {
      card: { transform: [{ translateY: focused ? -35 : 0 }, { scaleX: focused ? 1.015 : 1 }, { scaleY: focused ? 1.3 : 1 }] },
      badge: { alignSelf: 'flex-start' as const, transform: [{ scaleX: focused ? 1 / 1.015 : 1 }, { scaleY: focused ? 1 / 1.3 : 1 }] },
    };
  }
  return {
    card: {
      '--wps5-cc-focus': focused ? '1' : '0',
      // La entrada usa translate y el foco usa transform. Pueden coincidir.
      animation: `var(--wps5-cc-motion, wps5-cc-enter 350ms ${ease} ${delay}ms backwards)`,
      transition: `var(--wps5-cc-motion, --wps5-cc-focus 250ms ${ease}, width 300ms ${ease}, height 300ms ${ease})`,
      transform: `translateY(calc(-35px * var(--wps5-cc-focus))) scale(${x}, ${y})`,
    } as ViewStyle,
    badge: {
      alignSelf: 'flex-start',
      transform: `scale(calc(1 / ${x}), calc(1 / ${y}))`,
    } as ViewStyle,
  };
}

export function controlRowMotion(offset: number) {
  return {
    transform: [{ translateX: offset }],
    ...(web && { transition: `var(--wps5-cc-motion, transform 250ms ${ease})` }),
  };
}
