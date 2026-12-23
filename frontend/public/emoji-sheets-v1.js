// Draws the emoji of the picker into pictures of `columns` cells per row, away
// from the page: a colour emoji takes about 0.5 ms to shape and draw.
async function draw({ id, pictures, columns, cell, middle, font, ink }) {
  try {
    const canvas = new OffscreenCanvas(columns * cell, Math.ceil(pictures.length / columns) * cell);
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.font = font;
    g.fillStyle = ink;
    g.textAlign = "center";
    pictures.forEach((picture, index) => {
      // As a line box of the font's own height, centred in the cell.
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = g.measureText(picture);
      const x = (index % columns) * cell + middle;
      const y = Math.floor(index / columns) * cell + middle;
      g.fillText(picture, x, Math.round(y + (up - down) / 2));
    });
    self.postMessage({ id, picture: await canvas.convertToBlob() });
  } catch {
    self.postMessage({ id, picture: null });
  }
}

// One after the other: otherwise all are drawn before the first one is packed.
let last = Promise.resolve();
self.onmessage = ({ data }) => {
  last = last.then(() => draw(data));
};
