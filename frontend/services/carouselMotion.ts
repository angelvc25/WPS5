// El scroll nativo suavizado se reiniciaba con cada repetición del mando.
// Usamos el mismo índice fraccionario para la fila y el tamaño de las portadas.
export function animateCarousel(
  node: HTMLElement,
  position: { current: number },
  target: number,
  step: number,
) {
  const from = position.current;
  const clear = () => {
    delete node.dataset.wpsMoving;
    node.style.removeProperty('--carousel-position');
  };
  if (from === target || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    position.current = target;
    node.scrollLeft = target * step;
    return;
  }

  const start = performance.now();
  let frame: number;
  node.dataset.wpsMoving = '';
  const tick = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / 190));
    position.current = target + (from - target) * (1 - t) ** 2;
    node.scrollLeft = position.current * step;
    if (t === 1) {
      clear();
      return;
    }
    node.style.setProperty('--carousel-position', String(position.current));
    frame = requestAnimationFrame(tick);
  };
  tick(start);
  return () => {
    cancelAnimationFrame(frame);
    clear();
  };
}
