// Relay pairing uses one fixed QR Model 2 profile. No network or DOM access
// other than the supplied canvas. Version 8-M holds 152 bytes in byte mode.
(() => {
  'use strict';
  const size = 49, quiet = 4, scale = 10;
  const pattern = /^https:\/\/lubolin\.github\.io\/relay\/grid\/\?v=6#(\d{1,3}(?:\.\d{1,3}){3}):4433\/[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]\/[A-Za-z0-9_-]{32}$/;

  function validLink(link) {
    if (typeof link !== 'string' || link.length > 152) return false;
    const match = pattern.exec(link);
    if (!match || match[0] !== link) return false;
    const parts = match[1].split('.');
    if (parts.some(s => +s > 255 || String(+s) !== s)) return false;
    const [a, b] = parts.map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }

  // QR Reed-Solomon arithmetic in GF(256).
  function product(a, b) {
    let result = 0;
    while (b) {
      if (b & 1) result ^= a;
      a <<= 1;
      if (a & 256) a ^= 0x11d;
      b >>= 1;
    }
    return result;
  }

  function encode(link) {
    const data = new Uint8Array(154);
    let cursor = 0;
    function write(value, count) {
      while (count--) {
        data[cursor >> 3] |= ((value >> count) & 1) << (7 - (cursor & 7));
        cursor++;
      }
    }
    write(4, 4); // Byte mode. The validated URL is entirely ASCII.
    write(link.length, 8);
    for (let i = 0; i < link.length; i++) write(link.charCodeAt(i), 8);
    write(0, 4);
    for (let i = cursor >> 3, pad = 0; i < data.length; i++, pad++) {
      data[i] = pad % 2 ? 0x11 : 0xec;
    }

    const generator = [1];
    let root = 1;
    for (let i = 0; i < 22; i++) {
      generator.push(0);
      for (let j = i + 1; j > 0; j--) generator[j] ^= product(generator[j - 1], root);
      root = product(root, 2);
    }
    function parity(block) {
      const remainder = new Uint8Array(block.length + 22);
      remainder.set(block);
      for (let i = 0; i < block.length; i++) {
        const factor = remainder[i];
        for (let j = 0; j <= 22; j++) remainder[i + j] ^= product(factor, generator[j]);
      }
      return remainder.subarray(block.length);
    }
    const blocks = [data.subarray(0, 38), data.subarray(38, 76), data.subarray(76, 115), data.subarray(115)];
    const words = [];
    for (const group of [blocks, blocks.map(parity)]) {
      for (let i = 0; i < group[3].length; i++) {
        for (const block of group) if (i < block.length) words.push(block[i]);
      }
    }
    return words;
  }

  // Each M-level format codeword names its corresponding standard data mask.
  const formats = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
  const masks = [
    (x,y) => (x+y)%2 === 0, (x,y) => y%2 === 0, (x,y) => x%3 === 0,
    (x,y) => (x+y)%3 === 0, (x,y) => (Math.floor(y/2)+Math.floor(x/3))%2 === 0,
    (x,y) => (x*y)%2 + (x*y)%3 === 0, (x,y) => ((x*y)%2 + (x*y)%3)%2 === 0,
    (x,y) => ((x+y)%2 + (x*y)%3)%2 === 0,
  ];

  function matrix(words, mask) {
    const cells = Array.from({length: size}, () => Array(size).fill(null));
    for (let i = 0; i < size; i++) cells[6][i] = cells[i][6] = i % 2 === 0;
    // Finder patterns include a one-module white separator. Alignment
    // patterns overwrite the timing line where their centers overlap.
    function target(cx, cy, radius) {
      for (let y = Math.max(0, cy - radius); y <= Math.min(size - 1, cy + radius); y++) {
        for (let x = Math.max(0, cx - radius); x <= Math.min(size - 1, cx + radius); x++) {
          const r = Math.max(Math.abs(x - cx), Math.abs(y - cy));
          cells[y][x] = radius === 4 ? r === 3 || r < 2 : r !== 1;
        }
      }
    }
    target(3, 3, 4);
    target(45, 3, 4);
    target(3, 45, 4);
    for (const [x, y] of [[24, 6], [6, 24], [24, 24], [42, 24], [24, 42], [42, 42]]) {
      target(x, y, 2);
    }

    // Version 8 BCH codeword and both copies of the format bits.
    for (let i = 0; i < 18; i++) {
      const x = size - 11 + i % 3, y = Math.floor(i / 3);
      cells[y][x] = cells[x][y] = (0x085bc >> i) & 1;
    }
    for (let i = 0; i < 15; i++) {
      const bit = (formats[mask] >> i) & 1;
      if (i < 8) {
        cells[i < 6 ? i : i + 1][8] = bit;
        cells[8][size - 1 - i] = bit;
      } else {
        cells[8][i === 8 ? 7 : 14 - i] = bit;
        cells[size - 15 + i][8] = bit;
      }
    }
    cells[size - 8][8] = 1;

    let index = 0, up = true;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right--;
      for (let i = 0; i < size; i++) {
        const y = up ? size - 1 - i : i;
        for (let x = right; x >= right - 1; x--) {
          if (cells[y][x] !== null) continue;
          const bit = (words[index >> 3] >> (7 - (index & 7))) & 1;
          cells[y][x] = bit ^ masks[mask](x, y);
          index++;
        }
      }
      up = !up;
    }
    if (index !== words.length * 8) throw new Error('Unexpected QR layout');
    return cells;
  }

  function penalty(cells) {
    const rows = cells.map(row => row.map(Number).join(''));
    const columns = cells.map((_, x) => rows.map(row => row[x]).join(''));
    const centers = new Set();
    let cost = 0, dark = 0;
    for (const [axis, lines] of [rows, columns].entries()) {
      for (const [i, line] of lines.entries()) {
        for (const run of line.match(/0{5,}|1{5,}/g) || []) cost += run.length - 2;
        cost += 40 * (line.match(/(?=00001011101|10111010000)/g) || []).length;
        // Approximate finder patterns crossing on both axes can trick camera
        // detectors, especially beside the lower-right alignment pattern.
        for (const match of ('0'+line+'0').matchAll(/(?=0(101{2,5}01)0)/g)) {
          const center = match.index + (match[1].length - 1) / 2;
          for (let mid = Math.floor(center); mid <= Math.ceil(center); mid++) {
            if (!axis) centers.add(i*size + mid);
            else if (centers.has(mid*size + i)) cost += 2000;
          }
        }
      }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const v = rows[y][x];
      if (v === '1') dark++;
      if (x && y && v === rows[y-1][x] && v === rows[y][x-1] && v === rows[y-1][x-1]) cost += 3;
    }
    return cost + 10 * Math.floor(Math.abs(dark / (size * size) - 0.5) * 20);
  }

  globalThis.relayQR = function relayQR(canvas, phoneLink) {
    canvas.width = canvas.height = (size + quiet * 2) * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!validLink(phoneLink)) throw new TypeError('Invalid Relay pairing link');
    const words = encode(phoneLink);
    let cells, best = Infinity;
    for (let mask = 0; mask < masks.length; mask++) {
      const candidate = matrix(words, mask);
      const score = penalty(candidate);
      if (score < best) { cells = candidate; best = score; }
    }
    ctx.fillStyle = '#101820';
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (cells[y][x]) ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
      }
    }
  };
})();
