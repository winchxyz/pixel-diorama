// Draws the mark (a lit isometric block on a 16 x 16 pixel grid) and writes
// favicon.svg and docs/logo.svg:  node tools/logo.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// t top, l left wall, r right wall, w warm window, c cold window
const ROWS = [
  '................',
  '.......tt.......',
  '.....tttttt.....',
  '...tttttttttt...',
  '.tttttttttttttt.',
  '.llttttttttttrr.',
  '.llllttttttrrrr.',
  '.llllllttrrrrrr.',
  '.llwllllrrrrcrr.',
  '.llwwlllrrrccrr.',
  '.lllwlllrrrcrrr.',
  '.lllllllrrrrrrr.',
  '...lllllrrrrr...',
  '.....lllrrr.....',
  '.......lr.......',
  '................',
];
const INK = { t: '#ece6d6', l: '#3f6672', r: '#213c47', w: '#ffb060', c: '#58f0d0' };

// one rectangle per run of equal pixels in a row
function pixels(ox = 0, oy = 0, k = 1) {
  const out = [];
  ROWS.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let n = 1;
      while (x + n < row.length && row[x + n] === ch) n++;
      if (INK[ch]) out.push(`<rect x="${ox + x * k}" y="${oy + y * k}" width="${n * k}" height="${k}" fill="${INK[ch]}"/>`);
      x += n;
    }
  });
  return out.join('');
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" shape-rendering="crispEdges">`
  + `<rect width="64" height="64" rx="14" fill="#0b0d12" shape-rendering="auto"/>${pixels(4, 4, 3.5)}</svg>\n`;
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 356 64" width="356" height="64" role="img" aria-label="Pixel Diorama">`
  + `<rect width="64" height="64" rx="14" fill="#0b0d12"/><g shape-rendering="crispEdges">${pixels(4, 4, 3.5)}</g>`
  + `<text x="82" y="43" font-family="-apple-system,'SF Pro Display',Inter,system-ui,sans-serif" font-size="34" font-weight="600" letter-spacing="-.4" fill="#8a90ad">Pixel Diorama</text></svg>\n`;

fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
fs.writeFileSync(path.join(root, 'favicon.svg'), favicon);
fs.writeFileSync(path.join(root, 'docs', 'logo.svg'), logo);
// the same pixels for the page header, without the tile
console.log(`<svg viewBox="0 0 16 16" shape-rendering="crispEdges">${pixels()}</svg>`);
