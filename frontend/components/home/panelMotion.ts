import type { ViewStyle } from 'react-native';

// El navegador interpola entre los dos diseños incluso si el hilo JS está ocupado.
// Solo se animan las propiedades de navegación, nunca el ancho de la ventana.
export function panelMotion(style: ViewStyle, properties: string, duration = 300) {
  const timing = `var(--wps5-panel-time, ${duration}ms) cubic-bezier(.4,0,.2,1)`;
  return { ...style, transition: properties.split(' ').map(name => `${name} ${timing}`).join(', ') };
}

export function sectionStyle(hidden: boolean) {
  return panelMotion({
    opacity: hidden ? 0 : 1,
    maxHeight: hidden ? 0 : 2000,
    overflow: 'hidden',
    transform: [{ translateY: hidden ? -16 : 0 }],
  }, 'opacity max-height transform');
}

type PanelOptions = {
  focusArea: string;
  panelIndex: number;
  cardId?: string;
  height: number;
  cardSize: number;
  presentation: boolean;
};

export function panelStyles({ focusArea, panelIndex, cardId, height, cardSize, presentation }: PanelOptions) {
  const panel = focusArea === 'game_panel';
  const collapsed = panel || focusArea === 'library_grid';
  const widgets = focusArea === 'welcome_widgets' || focusArea === 'welcome_toolbar';
  const mini = collapsed || widgets;
  const lower = panel && cardId !== '5' && panelIndex >= 2;
  const deep = lower && panelIndex >= 4;
  const hideInfo = panel && panelIndex >= 4;
  const hideTop = lower || widgets;
  const duration = presentation ? 800 : 300;
  const spacerHeight = cardId === '1' ? Math.max(30, height - 623)
    : lower ? (deep ? 270 : 320)
    : collapsed ? height * 0.5 + 200 : Math.max(0, height - 388);

  return {
    headerStyle: panelMotion({
      opacity: mini || presentation ? 0 : 1,
      transform: [{ translateY: presentation ? -80 : mini ? -20 : 0 }],
      maxHeight: collapsed ? 0 : 100,
      paddingTop: collapsed ? 0 : 16,
      paddingBottom: collapsed ? 0 : 4,
      overflow: 'hidden',
    }, 'opacity transform max-height padding-top padding-bottom', duration),
    carouselStyle: panelMotion({
      opacity: mini || presentation ? 0 : 1,
      transform: [{ translateY: mini ? -20 : 0 }],
      height: collapsed ? 0 : cardSize + 104,
      marginBottom: collapsed ? 0 : -24,
      overflow: collapsed ? 'hidden' : 'visible',
    }, 'opacity transform height margin-bottom', duration),
    topBarMiniStyle: panelMotion({
      opacity: mini && !presentation ? 1 : 0,
      transform: [{ translateY: presentation ? -40 : mini ? 0 : -20 }],
      pointerEvents: mini && !presentation ? 'auto' : 'none',
    }, 'opacity transform', duration),
    gameInfoPanelStyle: panelMotion({
      transform: [{ translateY: collapsed && !lower ? -60 : 0 }],
    }, 'transform'),
    spacerStyle: panelMotion({
      minHeight: spacerHeight, justifyContent: 'flex-end', paddingBottom: 20,
    }, 'min-height'),
    topPanelStyle: panelMotion({
      opacity: hideTop ? 0 : 1,
      transform: [{ translateY: hideTop ? -20 : 0 }],
      maxHeight: hideTop ? 0 : 500,
      marginTop: hideTop ? -20 : 0,
      overflow: hideTop ? 'hidden' : 'visible',
    }, 'opacity transform max-height margin-top'),
    infoCardsStyle: panelMotion({
      opacity: hideInfo ? 0 : 1,
      transform: [{ translateY: hideInfo ? 20 : 0 }],
      maxHeight: hideInfo ? 0 : 200,
      overflow: 'hidden',
      marginBottom: 0,
    }, 'opacity transform max-height'),
    darkOverlayStyle: panelMotion({ opacity: lower ? 0.5 : 0 }, 'opacity'),
  };
}
