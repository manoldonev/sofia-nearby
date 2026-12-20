const MIN_TEXT_CONTRAST = 4.5;
const DARK_TEXT = "101820";
const LIGHT_TEXT = "FFFFFF";

function luminance(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

// The operator's colors keep the fill; the text flips to dark where white would be unreadable.
export function readableText(background, text) {
  if (contrast(background, text) >= MIN_TEXT_CONTRAST) return text;
  return contrast(background, DARK_TEXT) >= contrast(background, LIGHT_TEXT) ? DARK_TEXT : LIGHT_TEXT;
}
