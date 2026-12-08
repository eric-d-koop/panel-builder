import geometry from '../../../data/panel-geometry.json';

export type PanelSize = '28' | '42';
/**
 * Enclosure-dependent geometry in mm. The 42 in panel is data/panel-geometry.json; the 28 in panel is the same
 * width and layout, shortened. Its mounting-hole pattern and duct positions are approximate (no drawing).
 */
const SIZES = {
  '42': {
    height: geometry.enclosure.dimensionsMm.h, maxDoors: 4, ductSticks: 2, powerY: 733.5,
    bom: { enclosure: ['EN4280', '42 in enclosure, no cover'], ring: ['364450-04', 'Extension ring'], door: ['EN4260', 'Door / cover'] },
  },
  '28': {
    height: 711, maxDoors: 2, ductSticks: 1, powerY: 420,
    bom: { enclosure: ['EN2800', '28 in enclosure (ships with screw-on cover)'], ring: ['364450-03', 'Extension ring'], door: ['EN2860', 'Hinged door / cover'] },
  },
} as const;

/** Printed on the drawings so the extra depth is planned for. */
export const ringNote = (P: { size?: PanelSize } = {}) => `REQUIRED: extension ring ${SIZES[P.size ?? '42'].bom.ring[0]}. Plan for the added depth.`;

export function panelGeo(P: { size?: PanelSize } = {}) {
  const size: PanelSize = P.size ?? '42', s = SIZES[size], h = s.height, dy = h - SIZES['42'].height;
  const base = geometry.rails[0];
  const H = geometry.enclosure.mountingHoles;
  return {
    size, h, ...s,
    rail: { ...base, h: base.h + dy },
    ducts: geometry.ducts.map((d) => (d.orientation === 'vertical' ? { ...d, h: d.h + dy } : d)),
    ductBottom: 968 + dy,
    outletY: 1046 + dy,
    holes: { ...H, count: Math.floor((H.firstY + (H.count - 1) * H.pitchY + dy - H.firstY) / H.pitchY) + 1, extra: H.extra.map((e) => ({ x: e.x, ys: e.ys.map((y) => y + dy) })) },
    vb: { x: -230, y: -20, w: 850, h: h + 43 },
  };
}
