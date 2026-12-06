// Renders icon.svg into apple-icon.png (180px) and favicon.ico (16/32/48 PNG-in-ICO).
import sharp from "../node_modules/.pnpm/sharp@0.35.6_@types+node@20.19.43/node_modules/sharp/dist/index.mjs";
import fs from "node:fs";
const svg = fs.readFileSync("src/app/icon.svg");
await sharp(svg, { density: 384 }).resize(180, 180).png().toFile("src/app/apple-icon.png");
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map((s) => sharp(svg, { density: 384 }).resize(s, s).png().toBuffer()));
const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const dirs = pngs.map((p, i) => {
  const d = Buffer.alloc(16);
  d.writeUInt8(sizes[i], 0); d.writeUInt8(sizes[i], 1); d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6);
  d.writeUInt32LE(p.length, 8); d.writeUInt32LE(offset, 12); offset += p.length; return d;
});
fs.writeFileSync("src/app/favicon.ico", Buffer.concat([head, ...dirs, ...pngs]));
console.log("ok");
