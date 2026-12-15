// Visual themes rendered from the SAME storyboard.
// A theme is a plain object consumed by renderer + library drawing code.
//
// Styles: 'color' (colorful hand-drawn), 'bw' (minimal B&W hand-drawn),
// 'modern' (low-saturation explainer), 'whiteboard' (legacy marker style).
//
// Fields:
//   id            'bw' | 'color' | 'modern' | 'whiteboard'
//   bg            background fill
//   ink           main line color
//   inkSoft       secondary line color (backgrounds, distant elements)
//   lineWidth     base character line width (design px)
//   wobble        hand-drawn wobble amplitude
//   boil          per-frame line-boil amplitude (0 = perfectly still lines)
//   palette       named accent colors; in bw/whiteboard these collapse to
//                 grays / marker colors so library code can always use them
//   fillProps     whether props/backgrounds get color fills
//   fontDisplay   font family for on-screen text / labels
//   fontSub       font family for subtitles
//   subBg         subtitle backdrop (null = none, use outline)
//   subColor      subtitle text color
//   groundStyle   'line' | 'band' | 'none'

export const THEMES = {
  bw: {
    id: 'bw',
    bg: '#ffffff',
    ink: '#141414',
    inkSoft: '#9a9a9a',
    lineWidth: 13,
    wobble: 3.2,
    boil: 1.1,
    palette: {
      red: '#141414', orange: '#3d3d3d', yellow: '#6b6b6b', green: '#2e2e2e',
      blue: '#1f1f1f', purple: '#4a4a4a', pink: '#7a7a7a', brown: '#555555',
      skin: '#ffffff', sky: '#ffffff', ground: '#e8e8e8', accent: '#141414',
    },
    fillProps: false,
    fontDisplay: 'PatrickHand',
    fontSub: 'NotoSansBold',
    subBg: 'rgba(0,0,0,0.78)',
    subColor: '#ffffff',
    groundStyle: 'line',
  },
  color: {
    id: 'color',
    bg: '#fdf6e9',
    ink: '#263238',
    inkSoft: '#90a4ae',
    lineWidth: 12,
    wobble: 3.0,
    boil: 1.0,
    palette: {
      red: '#e4572e', orange: '#f2a541', yellow: '#ffd23f', green: '#5aa469',
      blue: '#3e7cb1', purple: '#7d5ba6', pink: '#ef7aa0', brown: '#8d6e63',
      skin: '#ffd9b3', sky: '#bfe3f2', ground: '#b9ddab', accent: '#e4572e',
    },
    fillProps: true,
    fontDisplay: 'PatrickHand',
    fontSub: 'NotoSansBold',
    subBg: 'rgba(20,24,28,0.82)',
    subColor: '#ffffff',
    groundStyle: 'band',
  },
  // Modern low-saturation explainer: muted slate/teal/terracotta/mustard
  // palette, cleaner lines (low wobble/boil), soft fills on a warm
  // off-white ground. fontDisplay stays PatrickHand rather than Caveat:
  // Caveat's cursive is harder to read at small diagram-label sizes on a
  // phone, while PatrickHand keeps the hand-drawn brand and stays legible.
  modern: {
    id: 'modern',
    bg: '#f3f0e9',
    ink: '#3a454f',
    inkSoft: '#93a1ab',
    lineWidth: 11,
    wobble: 1.2,
    boil: 0.3,
    palette: {
      red: '#bf6f5c', orange: '#c98f5f', yellow: '#d3ae57', green: '#7d9b84',
      blue: '#62879a', purple: '#85779f', pink: '#c98a94', brown: '#8a7364',
      skin: '#eac9a8', sky: '#c9d9dc', ground: '#b9c0ab', accent: '#4f7d8c',
    },
    fillProps: true,
    fontDisplay: 'PatrickHand',
    fontSub: 'NotoSansBold',
    subBg: 'rgba(46,58,66,0.88)',
    subColor: '#ffffff',
    groundStyle: 'band',
  },
  whiteboard: {
    id: 'whiteboard',
    bg: '#fcfcf8',
    ink: '#1b2a4a',
    inkSoft: '#8fa3c7',
    lineWidth: 11,
    wobble: 2.2,
    boil: 0,
    palette: {
      red: '#d64541', orange: '#e67e22', yellow: '#d9a404', green: '#2e9e62',
      blue: '#2563eb', purple: '#7c3aed', pink: '#db2777', brown: '#795548',
      skin: '#fcfcf8', sky: '#fcfcf8', ground: '#eef1f6', accent: '#d64541',
    },
    fillProps: false,
    fontDisplay: 'Caveat',
    fontSub: 'NotoSansBold',
    subBg: 'rgba(27,42,74,0.88)',
    subColor: '#ffffff',
    groundStyle: 'line',
  },
};

export function getTheme(id) {
  const t = THEMES[id];
  if (!t) throw new Error(`unknown style "${id}" (expected bw|color|modern|whiteboard)`);
  return t;
}
