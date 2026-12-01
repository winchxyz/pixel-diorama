// Looks: each one is a partial set of engine parameters.
export const PRESETS = {
  'Amber dusk': {
    grade: 0.85, keep: 0.7, lightCol: '#f0b24a', darkCol: '#4a2410', shadowCol: '#232c63', shadowMix: 0.85,
    bg: '#07060f', particleCol: '#ffd978',
  },
  'Violet ruin': {
    grade: 0.9, keep: 1.0, lightCol: '#a996ee', darkCol: '#2a1d4f', shadowCol: '#1c1640', shadowMix: 0.8,
    bg: '#06050d', particleCol: '#f1e8ff',
  },
  'Toxic lab': {
    grade: 0.95, keep: 1.0, lightCol: '#74f285', darkCol: '#0d3b1e', shadowCol: '#083021', shadowMix: 0.8,
    bg: '#030a06', particleCol: '#c4ffc9',
  },
  'Swamp': {
    grade: 0.85, keep: 0.9, lightCol: '#9dbd4c', darkCol: '#1f3312', shadowCol: '#12260f', shadowMix: 0.8,
    bg: '#050a05', particleCol: '#ffb84a',
  },
  'Mint': {
    grade: 0.9, keep: 0.8, lightCol: '#97fce4', darkCol: '#0e3d42', shadowCol: '#0a2a33', shadowMix: 0.8,
    bg: '#020a0b', particleCol: '#d4fff3',
  },
  'Ember': {
    grade: 0.9, keep: 0.6, lightCol: '#ff8a4f', darkCol: '#3d0f14', shadowCol: '#22123a', shadowMix: 0.85,
    bg: '#0a0508', particleCol: '#ffc089',
  },
  'Ink': {
    grade: 1.0, keep: 0.0, lightCol: '#e6e1d0', darkCol: '#2c2b35', shadowCol: '#16161f', shadowMix: 0.9,
    bg: '#08080b', particleCol: '#ffffff',
  },
  'Model colours': {
    grade: 0.0, keep: 0.0, lightCol: '#ffd9a0', darkCol: '#3a2a20', shadowCol: '#1d2150', shadowMix: 0.55,
    bg: '#07070c', particleCol: '#fff3c4',
  },
  // scenes that keep their own colours and live on lamps
  'Night street': {
    grade: 0.15, keep: 1.0, lightCol: '#a8d8d0', darkCol: '#0c1a22', shadowCol: '#081a24', shadowMix: 0.7,
    bg: '#020608', particleCol: '#d8fff4', daylight: 0.3,
  },
  'Blue hour': {
    grade: 0.15, keep: 1.0, lightCol: '#f3c9a0', darkCol: '#22384a', shadowCol: '#1f4a5c', shadowMix: 0.6,
    bg: '#16323a', particleCol: '#ffffff', daylight: 0.85,
  },
};
// every look states the daylight, so switching back from a night look restores it
for (const look of Object.values(PRESETS)) if (!('daylight' in look)) look.daylight = 1;
