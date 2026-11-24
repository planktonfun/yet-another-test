// ============================================================
// icons.js — every UI icon as inline SVG (64×64 viewBox), drawn in
// a chunky outlined style so they read at toolbar size.
// ============================================================
import { CROPS, ITEMS } from './palette.js';

const INK = '#3b2a1e';
const S = `stroke="${INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;
const wrap = (body) => `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const leaf = (c) => `<path d="M32 24 C26 14 18 10 14 12 C16 20 24 24 32 24Z" fill="${c}" ${S}/><path d="M32 24 C36 12 44 8 50 10 C48 18 40 24 32 24Z" fill="${c}" ${S}/><path d="M32 24 C31 14 32 8 33 5 C36 10 35 18 32 24Z" fill="${c}" ${S}/>`;

function crop(id) {
  const L = CROPS[id].look;
  switch (L.kind) {
    case 'bulb': return leaf(L.leaf) + `<circle cx="32" cy="40" r="16" fill="${L.color}" ${S}/><path d="M17 36 C20 24 44 24 47 36 C40 31 24 31 17 36Z" fill="${L.top}"/><path d="M32 56 L32 61" ${S}/><ellipse cx="25" cy="42" rx="4" ry="6" fill="#ffffff" opacity=".45"/>`;
    case 'root': return `<path d="M28 18 C24 8 18 6 16 9 C20 14 24 17 28 18Z M32 18 C32 8 34 4 36 4 C38 10 35 15 32 18Z M36 18 C42 10 48 9 50 12 C46 16 40 18 36 18Z" fill="${L.leaf}" ${S}/><path d="M20 20 C26 16 40 16 44 20 C44 32 38 46 32 60 C26 46 20 32 20 20Z" fill="${L.color}" ${S}/><path d="M26 28 L31 29 M28 38 L33 39 M35 33 L39 32" ${S} stroke-width="2"/>`;
    case 'berry': return `<path d="M14 26 C14 18 24 16 32 22 C40 16 50 18 50 26 C50 40 40 52 32 58 C24 52 14 40 14 26Z" fill="${L.color}" ${S}/><path d="M22 22 L28 14 L32 20 L36 14 L42 22 C36 26 28 26 22 22Z" fill="#4f9a3a" ${S}/>` + [[24, 34], [32, 32], [40, 34], [28, 42], [36, 42], [32, 50]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="1.6" ry="2.4" fill="#ffe08a"/>`).join('');
    case 'vine': return `<circle cx="32" cy="38" r="19" fill="${L.color}" ${S}/><path d="M32 20 L26 14 L30 22 L20 20 L28 25 L32 30 L36 25 L44 20 L34 22 L38 14Z" fill="#4f9a3a" ${S}/><ellipse cx="24" cy="36" rx="4" ry="6" fill="#ffffff" opacity=".4"/>`;
    case 'stalk': return `<path d="M18 58 C14 40 18 22 26 12 C24 30 26 46 30 58Z" fill="#8cc152" ${S}/><path d="M46 58 C50 40 46 22 38 12 C40 30 38 46 34 58Z" fill="#7fb53d" ${S}/><ellipse cx="32" cy="34" rx="9" ry="22" fill="${L.color}" ${S}/>` + [0, 1, 2, 3, 4].map((r) => `<path d="M25 ${22 + r * 6} L39 ${22 + r * 6}" stroke="#d9a72f" stroke-width="2"/>`).join('') + `<path d="M28 14 L28 54 M36 14 L36 54" stroke="#d9a72f" stroke-width="2"/>`;
    case 'melon': return `<circle cx="32" cy="36" r="21" fill="${L.color}" ${S}/><path d="M32 15 C22 24 22 48 32 57 M32 15 C42 24 42 48 32 57 M14 28 C20 36 20 44 16 48 M50 28 C44 36 44 44 48 48" stroke="${L.top}" stroke-width="3.5" fill="none"/><path d="M32 15 L34 8" ${S}/>`;
    case 'pumpkin': return `<path d="M30 14 C30 10 34 8 36 10 L34 16Z" fill="#5a7a2b" ${S}/><ellipse cx="32" cy="38" rx="24" ry="19" fill="${L.color}" ${S}/><path d="M32 19 C24 28 24 48 32 57 C40 48 40 28 32 19Z" fill="none" ${S} stroke-width="2.5"/><path d="M20 22 C12 32 14 48 22 55 M44 22 C52 32 50 48 42 55" fill="none" ${S} stroke-width="2.5"/>`;
    case 'hang': return `<path d="M26 20 C14 30 16 54 30 58 C44 60 48 46 40 34 C36 28 34 22 34 18Z" fill="${L.color}" ${S}/><path d="M24 20 C28 14 36 12 40 18 C36 22 28 24 24 20Z" fill="#4e7f2e" ${S}/><path d="M33 14 L36 6" ${S}/><ellipse cx="26" cy="40" rx="3" ry="7" fill="#ffffff" opacity=".3"/>`;
    case 'flower': return Array.from({ length: 12 }, (_, i) => `<ellipse cx="32" cy="14" rx="5" ry="11" fill="${L.color}" ${S} stroke-width="2" transform="rotate(${i * 30} 32 32)"/>`).join('') + `<circle cx="32" cy="32" r="11" fill="${L.top}" ${S}/><circle cx="29" cy="29" r="1.5" fill="#3b2a1e"/><circle cx="35" cy="33" r="1.5" fill="#3b2a1e"/><circle cx="31" cy="36" r="1.5" fill="#3b2a1e"/>`;
    case 'leafy': return `<path d="M32 58 C14 54 8 36 18 22 C22 30 26 34 32 36Z" fill="${L.color}" ${S}/><path d="M32 58 C50 54 56 36 46 22 C42 30 38 34 32 36Z" fill="${L.top}" ${S}/><path d="M32 58 C22 44 22 22 32 8 C42 22 42 44 32 58Z" fill="#4fa088" ${S}/><path d="M32 54 L32 16" ${S} stroke-width="2"/>`;
    case 'leek': return `<path d="M28 34 C22 22 16 12 12 8 C22 10 28 20 31 30Z" fill="${L.leaf}" ${S}/><path d="M36 34 C42 22 48 12 52 8 C42 10 36 20 33 30Z" fill="#62ad5c" ${S}/><path d="M32 32 C31 20 32 10 34 4 C36 14 35 24 33 32Z" fill="${L.leaf}" ${S}/><rect x="25" y="30" width="14" height="26" rx="5" fill="${L.color}" ${S}/><path d="M28 58 L27 62 M32 58 L32 62 M36 58 L37 62" ${S} stroke-width="2"/>`;
  }
  return '';
}

function packet(id) {
  const inner = crop(id);
  return `<path d="M12 10 L52 10 L50 58 L14 58Z" fill="#e8cf9a" ${S}/><path d="M12 10 L52 10 L50 18 L14 18Z" fill="#c9a66b" ${S}/><g transform="translate(17 19) scale(0.47)">${inner}</g>`;
}

function fish(color) {
  return `<path d="M8 32 C16 18 38 16 48 32 C38 48 16 46 8 32Z" fill="${color}" ${S}/><path d="M46 32 L58 20 L56 32 L58 44Z" fill="${color}" ${S}/><circle cx="18" cy="29" r="3" fill="#ffffff" ${S} stroke-width="2"/><path d="M26 26 C30 30 30 34 26 38" fill="none" ${S} stroke-width="2"/>`;
}

const ICONS = {
  hoe: `<path d="M14 54 L44 14" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><path d="M14 54 L44 14" stroke="#b07a45" stroke-width="4" stroke-linecap="round"/><path d="M38 10 L54 16 L50 24 L40 20Z" fill="#c4ccd4" ${S}/>`,
  can: `<path d="M16 26 L42 26 L40 52 L18 52Z" fill="#5aa0c8" ${S}/><path d="M40 32 L56 18 L58 22 L42 40" fill="#5aa0c8" ${S}/><path d="M20 26 C20 12 38 12 38 26" fill="none" ${S} stroke-width="4"/><ellipse cx="29" cy="26" rx="13" ry="3" fill="#7fc0e3" ${S} stroke-width="2"/><path d="M24 34 L24 46" stroke="#ffffff" stroke-width="3" stroke-linecap="round" opacity=".6"/>`,
  axe: `<path d="M18 56 L42 12" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><path d="M18 56 L42 12" stroke="#b07a45" stroke-width="4" stroke-linecap="round"/><path d="M36 10 C46 4 58 12 54 26 L40 22Z" fill="#c4ccd4" ${S}/>`,
  pick: `<path d="M20 56 L40 16" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><path d="M20 56 L40 16" stroke="#b07a45" stroke-width="4" stroke-linecap="round"/><path d="M16 18 C26 8 46 6 56 14 C46 12 30 16 22 22Z" fill="#a9b2ba" ${S}/>`,
  rod: `<path d="M10 56 C24 40 36 20 52 8" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><path d="M10 56 C24 40 36 20 52 8" fill="none" stroke="#b07a45" stroke-width="3.5" stroke-linecap="round"/><path d="M52 8 L54 40" stroke="${INK}" stroke-width="1.5"/><circle cx="54" cy="44" r="5" fill="#e63946" ${S} stroke-width="2"/><circle cx="18" cy="46" r="5" fill="#666" ${S} stroke-width="2"/>`,
  seeds: `<path d="M12 10 L52 10 L50 58 L14 58Z" fill="#e8cf9a" ${S}/><path d="M12 10 L52 10 L50 18 L14 18Z" fill="#c9a66b" ${S}/><ellipse cx="26" cy="36" rx="4" ry="6" fill="#8a5a33" transform="rotate(-20 26 36)"/><ellipse cx="38" cy="32" rx="4" ry="6" fill="#8a5a33" transform="rotate(20 38 32)"/><ellipse cx="33" cy="46" rx="4" ry="6" fill="#8a5a33"/>`,
  place: `<path d="M10 24 L32 14 L54 24 L54 48 L32 58 L10 48Z" fill="#c99a5e" ${S}/><path d="M10 24 L32 34 L54 24 M32 34 L32 58" fill="none" ${S}/>`,
  wood: `<rect x="8" y="22" width="44" height="22" rx="10" fill="#a8733f" ${S}/><ellipse cx="50" cy="33" rx="7" ry="11" fill="#e0b77a" ${S}/><ellipse cx="50" cy="33" rx="3" ry="5" fill="none" stroke="#a8733f" stroke-width="2"/><path d="M16 28 L34 28 M20 38 L40 38" stroke="#7e532b" stroke-width="2.5" stroke-linecap="round"/>`,
  stone: `<path d="M10 44 L16 24 L30 14 L46 18 L56 34 L50 50 L24 54Z" fill="#a3aab1" ${S}/><path d="M22 26 L30 22 M40 40 L48 36" stroke="#ffffff" stroke-width="3" stroke-linecap="round" opacity=".5"/>`,
  fiber: `<path d="M22 58 C18 40 14 24 18 8 M32 58 C32 40 30 22 34 6 M42 58 C46 40 50 26 46 10" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><path d="M22 58 C18 40 14 24 18 8 M32 58 C32 40 30 22 34 6 M42 58 C46 40 50 26 46 10" fill="none" stroke="#8cc152" stroke-width="3.5" stroke-linecap="round"/><rect x="18" y="36" width="28" height="8" rx="3" fill="#c99a5e" ${S}/>`,
  amber: `<path d="M32 6 L52 20 L48 46 L32 58 L16 46 L12 20Z" fill="#f4a52b" ${S}/><path d="M32 6 L32 58 M12 20 L52 20" stroke="#c97f12" stroke-width="2"/><path d="M22 22 L28 14" stroke="#fff5d6" stroke-width="4" stroke-linecap="round"/>`,
  egg: `<ellipse cx="32" cy="36" rx="16" ry="21" fill="#fbf6ea" ${S}/><ellipse cx="26" cy="28" rx="4" ry="7" fill="#ffffff"/>`,
  big_egg: `<ellipse cx="32" cy="35" rx="19" ry="24" fill="#f3d9b0" ${S}/><ellipse cx="25" cy="26" rx="5" ry="8" fill="#fff6e6"/><circle cx="40" cy="42" r="2" fill="#d9b585"/><circle cx="34" cy="50" r="1.6" fill="#d9b585"/>`,
  honey: `<rect x="14" y="20" width="36" height="36" rx="10" fill="#f2a71b" ${S}/><rect x="12" y="12" width="40" height="10" rx="3" fill="#ffffff" ${S}/><path d="M20 22 C20 30 24 30 24 26 C24 32 28 32 28 24" fill="#ffd166"/><rect x="20" y="34" width="24" height="12" rx="3" fill="#fff3d0" ${S} stroke-width="2"/>`,
  sprinkler: `<path d="M18 54 L46 54 L42 46 L22 46Z" fill="#7d858c" ${S}/><rect x="29" y="22" width="6" height="24" fill="#a8b0b8" ${S}/><circle cx="32" cy="20" r="7" fill="#a8b0b8" ${S}/><path d="M14 18 C16 12 20 10 22 12 M50 18 C48 12 44 10 42 12" fill="none" stroke="#5aa0c8" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="24" r="2.5" fill="#5aa0c8"/><circle cx="52" cy="24" r="2.5" fill="#5aa0c8"/>`,
  deluxe: `<path d="M18 54 L46 54 L42 46 L22 46Z" fill="#8f7a3a" ${S}/><rect x="29" y="22" width="6" height="24" fill="#e2b33c" ${S}/><circle cx="32" cy="20" r="8" fill="#e2b33c" ${S}/><path d="M10 16 C14 8 20 8 22 12 M54 16 C50 8 44 8 42 12 M32 4 L32 9" fill="none" stroke="#5aa0c8" stroke-width="3" stroke-linecap="round"/><circle cx="9" cy="23" r="2.5" fill="#5aa0c8"/><circle cx="55" cy="23" r="2.5" fill="#5aa0c8"/><path d="M26 18 L30 14" stroke="#fff5d6" stroke-width="2.5" stroke-linecap="round"/>`,
  beehive: `<path d="M10 22 L32 8 L54 22Z" fill="#c8553d" ${S}/><rect x="14" y="22" width="36" height="16" rx="3" fill="#f0c75e" ${S}/><rect x="14" y="38" width="36" height="16" rx="3" fill="#f3e0a6" ${S}/><rect x="26" y="48" width="12" height="4" rx="2" fill="${INK}"/><circle cx="48" cy="14" r="4" fill="#ffd166" ${S} stroke-width="2"/>`,
  coin: `<circle cx="32" cy="32" r="22" fill="#f6c443" ${S}/><circle cx="32" cy="32" r="15" fill="none" stroke="#d99a1e" stroke-width="3"/><path d="M32 22 L35 29 L42 29 L36 34 L38 41 L32 37 L26 41 L28 34 L22 29 L29 29Z" fill="#fff1b8"/>`,
  energy: `<path d="M36 4 L14 36 L30 36 L26 60 L50 26 L34 26Z" fill="#ffd84d" ${S}/>`,
  sun: `<circle cx="32" cy="32" r="12" fill="#ffd166" ${S}/>` + Array.from({ length: 8 }, (_, i) => `<path d="M32 6 L32 13" ${S} stroke="#f4a52b" transform="rotate(${i * 45} 32 32)"/>`).join(''),
  rain: `<path d="M16 38 C6 38 6 24 16 24 C18 14 34 12 38 22 C48 18 56 26 52 34 C52 38 48 38 46 38Z" fill="#c9d6e2" ${S}/><path d="M20 46 L16 56 M32 46 L28 56 M44 46 L40 56" stroke="#5aa0c8" stroke-width="4" stroke-linecap="round"/>`,
  snow: `<path d="M16 34 C6 34 6 20 16 20 C18 10 34 8 38 18 C48 14 56 22 52 30 C52 34 48 34 46 34Z" fill="#eef3f6" ${S}/><circle cx="20" cy="46" r="3.5" fill="#ffffff" ${S} stroke-width="2"/><circle cx="34" cy="52" r="3.5" fill="#ffffff" ${S} stroke-width="2"/><circle cx="46" cy="44" r="3.5" fill="#ffffff" ${S} stroke-width="2"/>`,
  spring: Array.from({ length: 5 }, (_, i) => `<ellipse cx="32" cy="17" rx="9" ry="12" fill="#f7b6cf" ${S} stroke-width="2.5" transform="rotate(${i * 72} 32 32)"/>`).join('') + `<circle cx="32" cy="32" r="7" fill="#ffd166" ${S} stroke-width="2.5"/>`,
  summer: `<circle cx="32" cy="32" r="13" fill="#ffd166" ${S}/>` + Array.from({ length: 8 }, (_, i) => `<path d="M32 4 L32 12" ${S} stroke="#f4a52b" transform="rotate(${i * 45} 32 32)"/>`).join(''),
  fall: `<path d="M32 58 L32 40 M32 40 C14 42 6 26 12 10 C22 14 26 6 32 4 C38 6 42 14 52 10 C58 26 50 42 32 40Z" fill="#e0782f" ${S}/><path d="M32 40 L32 14 M32 30 L22 22 M32 26 L42 18" stroke="#9a4a1e" stroke-width="2.5" stroke-linecap="round"/>`,
  winter: `<g ${S} stroke="#5aa0c8" stroke-width="4">` + [0, 60, 120].map((r) => `<path d="M32 6 L32 58 M26 12 L32 18 L38 12 M26 52 L32 46 L38 52" fill="none" transform="rotate(${r} 32 32)"/>`).join('') + `</g>`,
  bed: `<rect x="8" y="30" width="48" height="16" rx="4" fill="#5b8ed6" ${S}/><rect x="8" y="22" width="16" height="12" rx="4" fill="#ffffff" ${S}/><path d="M8 46 L8 54 M56 46 L56 54 M8 20 L8 46" ${S} stroke-width="4"/><path d="M40 10 L48 10 L40 20 L48 20" fill="none" stroke="#f4f0ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  bag: `<path d="M14 24 L50 24 L54 56 L10 56Z" fill="#b07a45" ${S}/><path d="M22 24 C22 10 42 10 42 24" fill="none" ${S} stroke-width="4"/><rect x="24" y="32" width="16" height="10" rx="3" fill="#e0b77a" ${S} stroke-width="2"/>`,
  menu: `<path d="M14 20 L50 20 M14 32 L50 32 M14 44 L50 44" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><path d="M14 20 L50 20 M14 32 L50 32 M14 44 L50 44" stroke="#fff4df" stroke-width="3" stroke-linecap="round"/>`,
  gear: `<path d="M28 6 L36 6 L37 13 L43 16 L49 11 L54 17 L49 23 L52 29 L58 30 L58 38 L51 39 L48 45 L53 51 L47 57 L41 52 L36 55 L35 60 L27 60 L26 54 L20 51 L14 56 L8 50 L13 44 L10 38 L4 37 L4 29 L11 28 L14 22 L9 16 L15 10 L21 15 L27 12Z" fill="#c9d6e2" ${S} transform="scale(0.94) translate(2 1)"/><circle cx="31" cy="32" r="8" fill="#fff4df" ${S}/>`,
  info: `<circle cx="32" cy="32" r="24" fill="#7fb7e0" ${S}/><circle cx="32" cy="20" r="3.5" fill="#fff"/><path d="M32 30 L32 46" stroke="#fff" stroke-width="6" stroke-linecap="round"/>`,
  close: `<path d="M18 18 L46 46 M46 18 L18 46" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><path d="M18 18 L46 46 M46 18 L18 46" stroke="#fff4df" stroke-width="4" stroke-linecap="round"/>`,
  heart: `<path d="M32 54 C10 40 6 28 12 18 C18 10 28 12 32 20 C36 12 46 10 52 18 C58 28 54 40 32 54Z" fill="#ff6b8a" ${S}/><ellipse cx="22" cy="24" rx="4" ry="5" fill="#fff" opacity=".5"/>`,
  heartEmpty: `<path d="M32 54 C10 40 6 28 12 18 C18 10 28 12 32 20 C36 12 46 10 52 18 C58 28 54 40 32 54Z" fill="#e3d2bd" ${S}/>`,
  star: `<path d="M32 6 L39 23 L58 24 L43 36 L48 55 L32 44 L16 55 L21 36 L6 24 L25 23Z" fill="#ffd166" ${S}/>`,
  chicken: `<path d="M14 40 C12 26 22 20 30 24 C32 14 44 12 46 22 L54 24 L46 28 C48 44 40 54 28 54 C20 54 14 48 14 40Z" fill="#ffffff" ${S}/><path d="M38 14 C40 8 44 8 44 12 C46 8 50 10 48 16Z" fill="#e63946" ${S} stroke-width="2"/><circle cx="41" cy="22" r="2" fill="${INK}"/><path d="M26 54 L24 60 M34 54 L36 60" ${S}/><path d="M18 36 C24 34 28 38 26 44" fill="none" ${S} stroke-width="2"/>`,
  coop: `<path d="M8 30 L32 10 L56 30Z" fill="#6b4a33" ${S}/><rect x="12" y="30" width="40" height="24" fill="#c0503a" ${S}/><rect x="26" y="38" width="12" height="16" fill="#3a2618" ${S} stroke-width="2"/><circle cx="32" cy="24" r="4" fill="#ffd98a" ${S} stroke-width="2"/>`,
  hand: `<path d="M20 34 L20 16 C20 12 26 12 26 16 L26 30 L26 10 C26 6 32 6 32 10 L32 30 L32 12 C32 8 38 8 38 12 L38 30 L38 18 C38 14 44 14 44 18 L44 40 C44 52 38 58 30 58 C22 58 16 52 12 44 L8 36 C6 32 12 28 16 32Z" fill="#f2c79f" ${S}/>`,
  ship: `<rect x="8" y="24" width="48" height="30" rx="4" fill="#a8733f" ${S}/><path d="M6 24 L58 24 L54 14 L10 14Z" fill="#8f5f33" ${S}/><path d="M8 34 L56 34 M8 44 L56 44" stroke="#7e532b" stroke-width="2.5"/><circle cx="32" cy="38" r="7" fill="#f6c443" ${S} stroke-width="2"/>`,
  shop: `<path d="M6 22 L14 8 L50 8 L58 22Z" fill="#e8594f" ${S}/><path d="M16 8 L12 22 M28 8 L26 22 M38 8 L40 22 M48 8 L52 22" stroke="#fff4df" stroke-width="4"/><rect x="10" y="22" width="44" height="32" fill="#e0b77a" ${S}/><rect x="16" y="32" width="14" height="22" fill="#a8733f" ${S} stroke-width="2"/><rect x="36" y="30" width="12" height="10" fill="#7fc0e3" ${S} stroke-width="2"/>`,
  trophy: `<path d="M18 8 L46 8 L44 30 C42 38 22 38 20 30Z" fill="#ffd166" ${S}/><path d="M18 14 C6 14 8 28 20 28 M46 14 C58 14 56 28 44 28" fill="none" ${S}/><rect x="28" y="38" width="8" height="10" fill="#e2b33c" ${S} stroke-width="2"/><rect x="18" y="48" width="28" height="8" rx="2" fill="#a8733f" ${S}/>`,
  check: `<path d="M12 34 L26 48 L52 18" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 34 L26 48 L52 18" fill="none" stroke="#8cd16a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
  lock: `<rect x="14" y="28" width="36" height="28" rx="5" fill="#c9a24a" ${S}/><path d="M22 28 L22 20 C22 8 42 8 42 20 L42 28" fill="none" ${S} stroke-width="4"/><circle cx="32" cy="40" r="4" fill="${INK}"/>`,
  water: `<path d="M32 6 C24 20 14 30 14 40 C14 50 22 58 32 58 C42 58 50 50 50 40 C50 30 40 20 32 6Z" fill="#5aa0c8" ${S}/><path d="M24 40 C24 46 28 50 32 50" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>`,
  craft: `<path d="M10 46 L30 26 L38 34 L18 54Z" fill="#b07a45" ${S}/><path d="M30 10 L50 10 L54 18 L46 26 L38 18Z" fill="#a9b2ba" ${S}/><path d="M38 18 L32 24" ${S}/><circle cx="48" cy="46" r="8" fill="#f4a52b" ${S}/>`,
  play: `<path d="M20 12 L52 32 L20 52Z" fill="#8cd16a" ${S}/>`,
  music: `<path d="M24 46 L24 14 L50 8 L50 40" fill="none" ${S} stroke-width="4"/><ellipse cx="18" cy="46" rx="8" ry="6" fill="#7fb7e0" ${S}/><ellipse cx="44" cy="40" rx="8" ry="6" fill="#7fb7e0" ${S}/>`,
  speaker: `<path d="M10 24 L22 24 L36 12 L36 52 L22 40 L10 40Z" fill="#7fb7e0" ${S}/><path d="M44 22 C50 28 50 36 44 42 M48 16 C58 26 58 38 48 48" fill="none" ${S}/>`,
  vibrate: `<rect x="22" y="10" width="20" height="44" rx="4" fill="#7fb7e0" ${S}/><path d="M12 22 L8 32 L12 42 M52 22 L56 32 L52 42" fill="none" ${S}/>`,
  eye: `<path d="M4 32 C16 14 48 14 60 32 C48 50 16 50 4 32Z" fill="#ffffff" ${S}/><circle cx="32" cy="32" r="9" fill="#7fb7e0" ${S}/>`,
  zoomIn: `<circle cx="28" cy="28" r="18" fill="#fff4df" ${S}/><path d="M42 42 L56 56" ${S} stroke-width="6"/><path d="M20 28 L36 28 M28 20 L28 36" ${S} stroke-width="4"/>`,
  zoomOut: `<circle cx="28" cy="28" r="18" fill="#fff4df" ${S}/><path d="M42 42 L56 56" ${S} stroke-width="6"/><path d="M20 28 L36 28" ${S} stroke-width="4"/>`,
  fish: fish('#9fb7c9'),
  pet: `<path d="M32 54 C10 40 6 28 12 18 C18 10 28 12 32 20 C36 12 46 10 52 18 C58 28 54 40 32 54Z" fill="#ff8fab" ${S}/><path d="M26 30 L30 34 L38 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  dig: `<path d="M8 50 C20 40 44 40 56 50 L56 56 L8 56Z" fill="#8a5a35" ${S}/><path d="M18 46 L22 44 M30 44 L34 44 M42 44 L46 46" stroke="#b07a45" stroke-width="3" stroke-linecap="round"/>`,
  twine: `<ellipse cx="32" cy="34" rx="20" ry="16" fill="#aed581" ${S}/><path d="M14 30 C24 24 40 24 50 30 M13 38 C24 32 40 32 51 38 M18 45 C28 40 38 40 47 45" fill="none" stroke="#7cb342" stroke-width="3"/><path d="M50 40 C56 46 58 52 54 56" fill="none" ${S}/>`,
  garden_salad: `<path d="M8 32 L56 32 C54 48 44 56 32 56 C20 56 10 48 8 32Z" fill="#f4f1ea" ${S}/><circle cx="22" cy="28" r="8" fill="#7cb342" ${S}/><circle cx="34" cy="24" r="9" fill="#9ccc65" ${S}/><circle cx="45" cy="29" r="7" fill="#e53935" ${S}/><path d="M24 30 L40 20" stroke="#f28a2e" stroke-width="5" stroke-linecap="round"/>`,
  strawberry_jam: `<rect x="16" y="22" width="32" height="34" rx="7" fill="#e57373" ${S}/><rect x="14" y="12" width="36" height="11" rx="3" fill="#f6c443" ${S}/><rect x="22" y="32" width="20" height="14" rx="3" fill="#fff3e0" ${S} stroke-width="2"/><circle cx="32" cy="39" r="4" fill="#e63946"/>`,
  corn_chowder: `<path d="M8 30 L56 30 C54 48 44 56 32 56 C20 56 10 48 8 30Z" fill="#a1887f" ${S}/><ellipse cx="32" cy="30" rx="24" ry="6" fill="#ffe082" ${S}/><circle cx="25" cy="29" r="2.5" fill="#f6d55c"/><circle cx="33" cy="31" r="2.5" fill="#f6d55c"/><circle cx="40" cy="28" r="2.5" fill="#f6d55c"/><path d="M26 18 C24 14 28 12 26 8 M36 18 C34 14 38 12 36 8" fill="none" stroke="#d6d0c6" stroke-width="3" stroke-linecap="round"/>`,
  pumpkin_pie: `<path d="M6 40 L58 40 L52 52 L12 52Z" fill="#c68642" ${S}/><path d="M8 40 C12 26 52 26 56 40Z" fill="#f08a24" ${S}/><path d="M20 34 L24 38 M32 31 L32 37 M44 34 L40 38" stroke="#fff3e0" stroke-width="3" stroke-linecap="round"/>`,
  winter_stew: `<path d="M8 30 L56 30 C54 48 44 56 32 56 C20 56 10 48 8 30Z" fill="#78909c" ${S}/><ellipse cx="32" cy="30" rx="24" ry="6" fill="#80cbc4" ${S}/><path d="M22 28 C26 24 30 30 34 26 M38 30 C40 27 44 28 46 26" stroke="#2f6b57" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M28 18 C26 14 30 12 28 8 M38 18 C36 14 40 12 38 8" fill="none" stroke="#d6d0c6" stroke-width="3" stroke-linecap="round"/>`,
  mic: `<rect x="22" y="6" width="20" height="34" rx="10" fill="#7fd3a0" ${S}/><path d="M26 16 L38 16 M26 23 L38 23 M26 30 L38 30" stroke="#3f8f5a" stroke-width="2.5" stroke-linecap="round"/><path d="M14 30 C14 42 22 49 32 49 C42 49 50 42 50 30" fill="none" ${S}/><path d="M32 49 L32 57 M22 57 L42 57" ${S}/>`,
  micOff: `<rect x="22" y="6" width="20" height="34" rx="10" fill="#c9bba6" ${S}/><path d="M14 30 C14 42 22 49 32 49 C42 49 50 42 50 30" fill="none" ${S}/><path d="M32 49 L32 57 M22 57 L42 57" ${S}/><path d="M12 10 L52 54" stroke="#3b2a1e" stroke-width="9" stroke-linecap="round"/><path d="M12 10 L52 54" stroke="#e85d4f" stroke-width="4.5" stroke-linecap="round"/>`,
  people: `<circle cx="43" cy="22" r="8" fill="#e8b48c" ${S}/><path d="M29 54 C29 40 36 34 43 34 C50 34 57 40 57 54Z" fill="#3d6fb6" ${S}/><circle cx="22" cy="24" r="9" fill="#f2c79f" ${S}/><path d="M6 56 C6 41 14 36 22 36 C30 36 38 41 38 56Z" fill="#e8574a" ${S}/>`,
  leave: `<path d="M12 8 H38 V56 H12Z" fill="#b9824a" ${S}/><path d="M18 14 H32 V50 H18Z" fill="#8b5a2b" opacity=".35"/><circle cx="32" cy="33" r="2.6" fill="${INK}"/><path d="M42 32 H58 M50 24 L58 32 L50 40" fill="none" ${S}/>`,
  link: `<path d="M27 37 L37 27" ${S}/><path d="M30 20 L36 14 C41 9 49 9 53 14 C57 18 57 25 52 30 L46 36" fill="none" ${S} stroke-width="6" stroke="#3b2a1e"/><path d="M30 20 L36 14 C41 9 49 9 53 14 C57 18 57 25 52 30 L46 36" fill="none" stroke="#f6c443" stroke-width="3"/><path d="M34 44 L28 50 C23 55 15 55 11 50 C7 46 7 39 12 34 L18 28" fill="none" ${S} stroke-width="6" stroke="#3b2a1e"/><path d="M34 44 L28 50 C23 55 15 55 11 50 C7 46 7 39 12 34 L18 28" fill="none" stroke="#f6c443" stroke-width="3"/>`,
};

export function icon(id) {
  if (id === 'gold') id = 'coin';
  if (ICONS[id]) return wrap(ICONS[id]);
  if (CROPS[id]) return wrap(crop(id));
  if (id && id.endsWith('_seed') && CROPS[id.slice(0, -5)]) return wrap(packet(id.slice(0, -5)));
  const it = ITEMS[id];
  return wrap(ICONS.place);
}
