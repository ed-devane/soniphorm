// Finding one picked colour in a picture. No browser code here.

// Hue in degrees, saturation and brightness from 0 to 1.
export function hsv(r, g, b) {
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  let hue = 0;
  if (span) {
    if (max === r) hue = ((g - b) / span + 6) % 6;
    else if (max === g) hue = (b - r) / span + 2;
    else hue = (r - g) / span + 4;
  }
  return [hue * 60, max ? span / max : 0, max / 255];
}

// Says whether a pixel is the picked colour. Tolerance is 0 to 1.
export function colourMatcher(colour, tolerance) {
  const [hue, sat, val] = hsv(...colour);
  // White, grey and black have no hue worth matching, so compare them directly.
  if (sat < 0.2 || val < 0.15) {
    const near = 20 + tolerance * 80;
    return (r, g, b) => Math.hypot(r - colour[0], g - colour[1], b - colour[2]) <= near;
  }
  // Matching by hue puts up with shade and uneven light.
  const near = 6 + tolerance * 39;
  const minSat = Math.max(0.2, sat * 0.5);
  const minVal = Math.max(0.12, val * 0.35);
  return (r, g, b) => {
    const [h, s, v] = hsv(r, g, b);
    const apart = Math.abs(h - hue);
    return s >= minSat && v >= minVal && Math.min(apart, 360 - apart) <= near;
  };
}

// Share of each zone (0 to 1) covered by the colour. pixels is RGBA.
export function zoneColour(pixels, width, height, cols, rows, matches) {
  const total = new Array(cols * rows).fill(0);
  const count = new Array(cols * rows).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const zone = Math.floor((y * rows) / height) * cols + Math.floor((x * cols) / width);
      const i = (y * width + x) * 4;
      if (matches(pixels[i], pixels[i + 1], pixels[i + 2])) total[zone]++;
      count[zone]++;
    }
  }
  return total.map((n, z) => n / count[z]);
}
