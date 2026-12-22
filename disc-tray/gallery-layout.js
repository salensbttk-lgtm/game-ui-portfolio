// Gallery calibration from cartridge-demo-v2 (1436 × 822 reference).
const CARD_COUNT = 5;
// Two gentle oscillations, then rest. Repeat only after a five-second hover.
export function hoverWobble(seconds, reduced = false) {
  if (reduced || seconds < 0) return 0;
  const phase = seconds % 5;
  return phase < .9 ? Math.sin(phase / .9 * Math.PI * 4) * .045 * Math.sin(Math.PI * phase / .9) : 0;
}
export const ease = value => { const t=Math.max(0,Math.min(1,value));return t*t*(3-2*t); };
// Wrap positions around six cards so the first and last also have neighbours.
export const wrapIndex = value => ((value % CARD_COUNT) + CARD_COUNT) % CARD_COUNT;
export const galleryDistance = value => wrapIndex(value + CARD_COUNT / 2) - CARD_COUNT / 2;

export const DISC_GALLERY_FOV = 39;

export function scaleProjectedMatrix(matrix, pivot, scale) {
  if (scale === 1) return matrix;
  const elements = matrix.elements;
  const { x, y, z } = pivot;
  const depth = elements[2] * x + elements[6] * y + elements[10] * z + elements[14];
  if (Math.abs(depth) < 1e-8) return matrix;
  // Scale screen x and y around the hub after perspective division, keeping depth.
  const pivotWeight = (1 - scale) / depth;
  const offsetX = (elements[0] * x + elements[4] * y + elements[8] * z + elements[12]) * pivotWeight;
  const offsetY = (elements[1] * x + elements[5] * y + elements[9] * z + elements[13]) * pivotWeight;
  for (let column = 0; column < 16; column += 4) {
    elements[column] = scale * elements[column] + offsetX * elements[column + 2];
    elements[column + 1] = scale * elements[column + 1] + offsetY * elements[column + 2];
  }
  return matrix;
}

const referenceWidth = 1436;
const referenceHeight = 822;
// Reference silhouette measurements: hub x/y, face-on diameter, pitch, yaw, and roll.
// The endpoints keep the repeating discs out of view while they wrap.
const poses = [
  [-312, 537, 266, -36,  35,  4],
  [ -11, 551, 348, -29.1, 11.35, 5],
  [ 314, 508, 417, -29.5, -11.5, 7],
  [ 718, 397, 552, -25.5, -33.6, 9],
  [1282, 219, 634, -19.1, -53.2, 12],
  [2050, -24, 695, -14, -68, 14],
  [3055,-310, 747, -10, -78, 16],
];

function interpolate(a, b, c, d, t) {
  const rise = (c - a) / 2;
  const fall = (d - b) / 2;
  const distance = c - b;
  return b + t * (rise + t * (3 * distance - 2 * rise - fall + t * (rise + fall - 2 * distance)));
}

export function discPose(index, offset, aspect, view) {
  const slot = galleryDistance(index - offset);
  const start = Math.floor(slot) + 3;
  const t = slot + 3 - start;
  const a = poses[Math.max(0, start - 1)];
  const b = poses[start], c = poses[start + 1];
  const d = poses[Math.min(poses.length - 1, start + 2)];
  const [x, y, diameter, pitch, yaw, roll] = b.map((value, field) =>
    interpolate(a[field], value, c[field], d[field], t));
  const fit = Math.min(1, aspect / 1.25);
  const spread = Math.max(1, fit * (referenceWidth / referenceHeight) / aspect);
  return {
    slot,
    x: .5 + (x / referenceWidth - .5) * spread * view.gapX / 100 + view.x / 100,
    y: .5 + (y / referenceHeight - .5) * fit * view.gapY / 100 + view.y / 100,
    width: diameter / referenceHeight / aspect * fit,
    z: 5.2 * poses[3][2] / diameter,
    pitch: pitch + view.pitch,
    yaw: yaw + view.yaw,
    roll: roll + view.roll,
  };
}

export function spreadDiscPoses(poses, slides, viewScale) {
  const spaces = slides.map((slide, index) => ease(slide) * poses[index].width * viewScale);
  if (!spaces.some(Boolean)) return poses;
  return poses.map(pose => {
    let x = pose.x;
    for (const [index, space] of spaces.entries()) {
      const direction = Math.sign(pose.slot - poses[index].slot);
      x += space * direction * (direction < 0 ? .18 : .43);
    }
    return { ...pose, x };
  });
}
