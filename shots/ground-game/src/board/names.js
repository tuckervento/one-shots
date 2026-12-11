// Plain names for the 22 positions: a short chalkboard label for the disc and a full name
// a casual fan understands.
export const POSITIONS = {
  C: ['C', 'Center'],
  LG: ['LG', 'Left guard'],
  RG: ['RG', 'Right guard'],
  LT: ['LT', 'Left tackle'],
  RT: ['RT', 'Right tackle'],
  TE: ['TE', 'Tight end'],
  X: ['X', 'Wide receiver (left)'],
  Z: ['Z', 'Wide receiver (right)'],
  QB: ['QB', 'Quarterback'],
  FB: ['FB', 'Fullback'],
  HB: ['HB', 'Halfback'],
  DE1: ['DE', 'Defensive end'],
  DT1: ['DT', 'Defensive tackle'],
  DT2: ['DT', 'Defensive tackle'],
  DE2: ['DE', 'Defensive end'],
  SAM: ['LB', 'Linebacker (strong side)'],
  MIKE: ['LB', 'Linebacker (middle)'],
  WILL: ['LB', 'Linebacker (weak side)'],
  SS: ['SS', 'Strong safety'],
  FS: ['FS', 'Free safety'],
  CB1: ['CB', 'Cornerback'],
  CB2: ['CB', 'Cornerback'],
};

function entry(id) {
  const e = POSITIONS[id];
  if (!e) throw new Error(`names: unknown player "${id}"`);
  return e;
}

export const shortLabel = (id) => entry(id)[0];
export const fullName = (id) => entry(id)[1];
