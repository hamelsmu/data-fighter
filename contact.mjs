// The engine tests a melee strike against the defender's center line and a
// projectile against the width of their body. Training draws the same shapes.
export const contact = {halfWidth:36, meleeBehind:16, aboveHead:15, belowFeet:16};
export const hurtHeight = f => f.low ? 109 : 175;
export const shotRadius = spec => spec.radius || 14;
