// El centro seleccionado queda fijo. A cada lado se reserva la mitad
// del espacio extra de la portada ampliada y su anillo.
export function carouselOffset(distance: number, cardSize: number) {
  return (distance * 114 + Math.sign(distance) * 33) * cardSize / 106;
}
