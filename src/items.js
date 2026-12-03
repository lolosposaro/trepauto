// Cargo catalog. size = full extents in meters [length(x), height(y), width(z)]; shape: box | cyl | ball.
export const ITEMS = [
  { id: 'bottles', name: 'Cajón de botellas', emoji: '🍾', shape: 'box', size: [0.5, 0.32, 0.36], mass: 18, points: 10, color: 0x2e7d4f, tip: 'Pesado: va abajo' },
  { id: 'cooler', name: 'Conservadora', emoji: '🧊', shape: 'box', size: [0.6, 0.42, 0.4], mass: 12, points: 15, color: 0x2b8fd6, tip: 'Estable' },
  { id: 'suitcase', name: 'Valija', emoji: '🧳', shape: 'box', size: [0.7, 0.5, 0.26], mass: 15, points: 15, color: 0xc0392b, tip: 'Alta y finita' },
  { id: 'box', name: 'Caja de mudanza', emoji: '📦', shape: 'box', size: [0.5, 0.5, 0.5], mass: 8, points: 10, color: 0xc89b62, tip: 'Clásica' },
  { id: 'gas', name: 'Garrafa', emoji: '🛢️', shape: 'cyl', size: [0.3, 0.5, 0.3], mass: 13, points: 20, color: 0x1565c0, tip: 'Se puede caer y rodar' },
  { id: 'surf', name: 'Tabla de surf', emoji: '🏄', shape: 'box', size: [2.0, 0.07, 0.5], mass: 4, points: 40, color: 0xffb03b, tip: 'Larga: sobresale' },
  { id: 'chairs', name: 'Sillas plegables', emoji: '🪑', shape: 'box', size: [0.9, 0.1, 0.5], mass: 5, points: 20, color: 0x8e44ad, tip: 'Planas, se deslizan' },
  { id: 'plant', name: 'Maceta con planta', emoji: '🪴', shape: 'cyl', size: [0.45, 0.4, 0.45], mass: 10, points: 30, color: 0xb5651d, tip: 'Pesada arriba' },
  { id: 'grill', name: 'Parrilla portátil', emoji: '🔥', shape: 'box', size: [0.6, 0.4, 0.4], mass: 9, points: 20, color: 0x37474f, tip: 'Infaltable' },
  { id: 'melon', name: 'Sandía', emoji: '🍉', shape: 'ball', size: [0.36, 0.36, 0.36], mass: 6, points: 35, color: 0x4caf50, tip: 'Rueda sola' },
  { id: 'mattress', name: 'Colchón inflable', emoji: '🛏️', shape: 'box', size: [1.5, 0.22, 0.9], mass: 3, points: 30, color: 0x26c6da, tip: 'Liviano: vuela' },
  { id: 'rod', name: 'Caña de pescar', emoji: '🎣', shape: 'box', size: [1.8, 0.05, 0.05], mass: 1, points: 35, color: 0x795548, tip: 'Finita y larga' },
  { id: 'tv', name: 'Televisor', emoji: '📺', shape: 'box', size: [0.9, 0.56, 0.1], mass: 8, points: 45, color: 0x212121, tip: 'Alto y finito' },
  { id: 'cake', name: 'Torta de la abuela', emoji: '🎂', shape: 'cyl', size: [0.32, 0.18, 0.32], mass: 2, points: 50, color: 0xf8bbd0, tip: 'Liviana y valiosa' },
  { id: 'dog', name: 'Cucha del perro', emoji: '🐶', shape: 'box', size: [0.7, 0.55, 0.55], mass: 7, points: 25, color: 0xe57373, tip: 'Voluminosa' },
];

export const MAX_ITEMS = 6;
export const MAX_STRAPS = 3;
