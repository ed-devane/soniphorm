// Draws the stick figure: the chosen parts heavy and red, the rest light.

const BONES = [[11, 12], [23, 24], [11, 23], [12, 24],
  [11, 13, 'leftArm'], [13, 15, 'leftArm'], [15, 19, 'leftArm'], [12, 14, 'rightArm'], [14, 16, 'rightArm'], [16, 20, 'rightArm'],
  [23, 25, 'leftLeg'], [25, 27, 'leftLeg'], [27, 31, 'leftLeg'], [24, 26, 'rightLeg'], [26, 28, 'rightLeg'], [28, 32, 'rightLeg'],
  [7, 0, 'head'], [0, 8, 'head']];

// points are 0 to 1 across and down; dot is one screen pixel in canvas units.
export function drawFigure(g, width, height, points, parts, mirrored, dot, only = false) {
  const at = (i) => [(mirrored ? 1 - points[i].x : points[i].x) * width, points[i].y * height];
  for (const [a, b, part] of BONES) {
    const lit = parts.includes(part);
    if (only && part && !lit) continue; // only: the other limbs are left out, the trunk stays
    for (const [colour, thick] of [['#000000', lit ? 10 : 6], [lit ? '#ff3b30' : '#ffffff', lit ? 6 : 2]]) {
      g.strokeStyle = colour;
      g.lineWidth = thick * dot;
      g.beginPath();
      g.moveTo(...at(a));
      g.lineTo(...at(b));
      g.stroke();
    }
  }
}
