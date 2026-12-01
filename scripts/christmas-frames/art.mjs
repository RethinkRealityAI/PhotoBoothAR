/**
 * Christmas Frames (2026 refresh) — hand-drawn SVG, one string per LAYER.
 *
 * Every layer is a full 1080x1920 transparent canvas: the booth draws each one
 * full-frame and animates it (lib/studio/animation.ts layerMotion2D), so a
 * frame is split by what MOVES — the bow drops in and sways, the lights
 * twinkle, the snow drifts. Art stays out of the face zone (about x 160..920,
 * y 360..1400): guests stand there.
 *
 * Name frames leave the booth's lettering band EMPTY and design a plate around
 * it (lib/letteringFit.ts regionForPlacement at 1080x1920):
 *     top    x 108..972, y 86..230       bottom x 108..972, y 1680..1824
 *
 * Text uses self-hosted faces from public/fonts (render.mjs loads them into the
 * page, because an SVG <img> cannot load web fonts).
 *
 * Pure: `frames` maps frame id -> { layerFile: svgString }.
 */

export const W = 1080;
export const H = 1920;

let seed = 0x5eed2026;
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const reseed = (s) => { seed = s >>> 0; };
const f = (n) => (Math.round(n * 10) / 10).toString();
const inFace = (x, y, pad = 0) => x > 160 - pad && x < 920 + pad && y > 360 - pad && y < 1400 + pad;

/* ── Shared paint ──────────────────────────────────────────────────────── */
const DEFS = `
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FFF3C9"/><stop offset="0.28" stop-color="#F0CB6E"/>
    <stop offset="0.52" stop-color="#C9952F"/><stop offset="0.7" stop-color="#F6DA8A"/>
    <stop offset="1" stop-color="#94621C"/></linearGradient>
  <linearGradient id="goldV" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFF0BE"/><stop offset="0.45" stop-color="#E7B95A"/>
    <stop offset="0.62" stop-color="#B8822A"/><stop offset="1" stop-color="#F2D27E"/></linearGradient>
  <linearGradient id="goldH" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#9A6A22"/><stop offset="0.25" stop-color="#F7DC8E"/>
    <stop offset="0.5" stop-color="#C79534"/><stop offset="0.75" stop-color="#FFF0BC"/>
    <stop offset="1" stop-color="#9A6A22"/></linearGradient>
  <linearGradient id="emerald" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#14473A"/><stop offset="1" stop-color="#05201A"/></linearGradient>
  <linearGradient id="satin" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#7E0E1A"/><stop offset="0.22" stop-color="#E23345"/>
    <stop offset="0.42" stop-color="#FF7A86"/><stop offset="0.58" stop-color="#C81E30"/>
    <stop offset="1" stop-color="#6A0A15"/></linearGradient>
  <linearGradient id="satinV" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#7E0E1A"/><stop offset="0.25" stop-color="#E23345"/>
    <stop offset="0.45" stop-color="#FF8A95"/><stop offset="0.6" stop-color="#C81E30"/>
    <stop offset="1" stop-color="#6A0A15"/></linearGradient>
  <linearGradient id="cream" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFFBF1"/><stop offset="1" stop-color="#F1E6CF"/></linearGradient>
  <radialGradient id="baubleRed" cx="0.35" cy="0.3" r="0.8">
    <stop offset="0" stop-color="#FFB3B8"/><stop offset="0.25" stop-color="#E3283B"/><stop offset="1" stop-color="#5E0610"/></radialGradient>
  <radialGradient id="baubleGold" cx="0.35" cy="0.3" r="0.8">
    <stop offset="0" stop-color="#FFF6D2"/><stop offset="0.3" stop-color="#E5B650"/><stop offset="1" stop-color="#6E4510"/></radialGradient>
  <radialGradient id="baubleGreen" cx="0.35" cy="0.3" r="0.8">
    <stop offset="0" stop-color="#B9F0D2"/><stop offset="0.3" stop-color="#1E7A55"/><stop offset="1" stop-color="#03261A"/></radialGradient>
  <radialGradient id="warm" cx="0.5" cy="0.5" r="0.5">
    <stop offset="0" stop-color="#FFF4D6"/><stop offset="0.35" stop-color="#FFD27A" stop-opacity="0.85"/>
    <stop offset="1" stop-color="#FFB33A" stop-opacity="0"/></radialGradient>
  <radialGradient id="snowDot" cx="0.5" cy="0.5" r="0.5">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset="0.55" stop-color="#FFFFFF" stop-opacity="0.85"/>
    <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
  <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%">
    <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000" flood-opacity="0.45"/></filter>
  <filter id="soft" x="-30%" y="-30%" width="160%" height="160%">
    <feDropShadow dx="0" dy="3" stdDeviation="3.5" flood-color="#000" flood-opacity="0.45"/></filter>
  <filter id="glow" x="-80%" y="-80%" width="260%" height="260%">
    <feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="bigGlow" x="-100%" y="-100%" width="300%" height="300%">
    <feGaussianBlur stdDeviation="16" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="paper" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="11" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.45  0 0 0 0 0.36  0 0 0 0 0.22  0 0 0 0.16 0" result="g"/>
    <feComposite in="g" in2="SourceGraphic" operator="in" result="gi"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="gi"/></feMerge></filter>
  <filter id="ink" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 1.45" result="holes"/>
    <feComposite in="SourceGraphic" in2="holes" operator="in"/></filter>
  <filter id="wool" x="-2%" y="-2%" width="104%" height="104%">
    <feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="2" seed="3" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feDropShadow in="d" dx="0" dy="6" stdDeviation="7" flood-color="#1a0006" flood-opacity="0.55"/></filter>
`;

const svg = (body, extraDefs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${DEFS}${extraDefs}</defs>${body}</svg>`;

const SCRIPT = "'Pinyon Script'";
const CINZEL = "'Cover Cinzel'";
const ABRIL = "'Cover Abril'";
const JOST = "'Jost'";
const PLAYFAIR = "'Cover Playfair'";
const CORM = "'Cormorant Garamond'";

const text = (t, x, y, size, family, fill, extra = '') =>
  `<text x="${f(x)}" y="${f(y)}" font-family="${family}" font-size="${size}" fill="${fill}" text-anchor="middle" ${extra}>${t}</text>`;

const STAR4 = (r) => `M0,${-r}C${r * 0.12},${-r * 0.12} ${r * 0.12},${-r * 0.12} ${r},0C${r * 0.12},${r * 0.12} ${r * 0.12},${r * 0.12} 0,${r}C${-r * 0.12},${r * 0.12} ${-r * 0.12},${r * 0.12} ${-r},0C${-r * 0.12},${-r * 0.12} ${-r * 0.12},${-r * 0.12} 0,${-r}Z`;
const STAR5 = (r, ri = r * 0.45) => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? ri : r;
    d += `${i ? 'L' : 'M'}${f(Math.cos(a) * rr)},${f(Math.sin(a) * rr)}`;
  }
  return d + 'Z';
};
/** A six-armed snowflake, stroked. */
const flake = (x, y, r, sw = 2.4, op = 0.95, rot = 0) => {
  let arms = '';
  for (let i = 0; i < 6; i++) {
    arms += `<g transform="rotate(${i * 60})"><path d="M0,0V${f(-r)}M0,${f(-r * 0.55)}L${f(-r * 0.24)},${f(-r * 0.78)}M0,${f(-r * 0.55)}L${f(r * 0.24)},${f(-r * 0.78)}M0,${f(-r * 0.28)}L${f(-r * 0.16)},${f(-r * 0.42)}M0,${f(-r * 0.28)}L${f(r * 0.16)},${f(-r * 0.42)}"/></g>`;
  }
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${rot})" stroke="#fff" stroke-width="${sw}" stroke-linecap="round" fill="none" opacity="${op}">${arms}</g>`;
};
const sparkle = (x, y, r, fill = 'url(#gold)') => `<path d="${STAR4(r)}" transform="translate(${f(x)} ${f(y)})" fill="${fill}"/>`;

/** Points along the frame edges, outside the face zone. */
function edgeScatter(n, { pad = 30, minGap = 60, top = 40, bottom = 1880, left = 30, right = 1050, avoid = () => false } = {}) {
  const pts = [];
  let tries = 0;
  while (pts.length < n && tries++ < 30000) {
    const x = left + rand() * (right - left);
    const y = top + rand() * (bottom - top);
    if (inFace(x, y, pad) || avoid(x, y)) continue;
    if (pts.some(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < minGap * minGap)) continue;
    pts.push([x, y]);
  }
  return pts;
}

/** A glass bauble hanging from a thread: cap at (x, y + len). */
function bauble(x, y, len, r, grad, { thread = '#E9C46A', star = false } = {}) {
  const cy = y + len + r * 0.9;
  return `<g>
    <path d="M${f(x)},${f(y)}V${f(y + len)}" stroke="${thread}" stroke-width="2.2"/>
    <g filter="url(#soft)">
      <circle cx="${f(x)}" cy="${f(cy)}" r="${f(r)}" fill="url(#${grad})"/>
      <path d="M${f(x - r * 0.92)},${f(cy)}C${f(x - r * 0.5)},${f(cy + r * 0.22)} ${f(x + r * 0.5)},${f(cy + r * 0.22)} ${f(x + r * 0.92)},${f(cy)}" stroke="#FFE7A8" stroke-opacity="0.7" stroke-width="${f(r * 0.07)}" fill="none"/>
      <ellipse cx="${f(x - r * 0.35)}" cy="${f(cy - r * 0.4)}" rx="${f(r * 0.22)}" ry="${f(r * 0.13)}" transform="rotate(-35 ${f(x - r * 0.35)} ${f(cy - r * 0.4)})" fill="#fff" opacity="0.75"/>
      <rect x="${f(x - r * 0.24)}" y="${f(y + len - 2)}" width="${f(r * 0.48)}" height="${f(r * 0.3)}" rx="3" fill="url(#goldH)"/>
      ${star ? `<path d="${STAR5(r * 0.34)}" transform="translate(${f(x)} ${f(cy + r * 0.05)})" fill="url(#gold)" opacity="0.95"/>` : ''}
    </g></g>`;
}

/* ═════ 1. Holiday Party — the HOST's company name on a gilded plaque ═════
 * Lettering: eventText, top band (y 86..230), label caps, champagne gold.  */
function officeParty() {
  const deco = (sx, sy) => {
    // Art-deco corner: stepped gold rules and a sunburst fan.
    let rays = '';
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      rays += `<path d="M0,0L${f(Math.cos(a) * 150)},${f(Math.sin(a) * 150)}" stroke="url(#gold)" stroke-width="${i % 2 ? 1.6 : 3}" opacity="${i % 2 ? 0.7 : 1}"/>`;
    }
    return `<g transform="translate(${sx ? W - 40 : 40} ${sy ? H - 40 : 40}) scale(${sx ? -1 : 1} ${sy ? -1 : 1})" filter="url(#soft)">
      ${rays}
      <path d="M150,0A150,150 0 0 1 0,150" stroke="url(#gold)" stroke-width="3" fill="none"/>
      <path d="M118,0A118,118 0 0 1 0,118" stroke="url(#gold)" stroke-width="1.5" fill="none"/>
      <path d="M0,200V0H200" stroke="url(#gold)" stroke-width="6" fill="none"/>
      <path d="M22,240V22H240" stroke="url(#gold)" stroke-width="2" fill="none"/>
      <rect x="-9" y="-9" width="18" height="18" transform="rotate(45)" fill="url(#gold)"/>
    </g>`;
  };
  // The plaque the company name sits in: x 70..1010, y 70..246.
  const plaque = `
    <g filter="url(#shadow)">
      <path d="M118,70H962L1010,118V198L962,246H118L70,198V118Z" fill="url(#emerald)"/>
      <path d="M118,70H962L1010,118V198L962,246H118L70,198V118Z" fill="none" stroke="url(#goldH)" stroke-width="6"/>
      <path d="M126,84H954L994,124V192L954,232H126L86,192V124Z" fill="none" stroke="url(#gold)" stroke-width="1.6" opacity="0.9"/>
    </g>
    <path d="M540,40l14,14-14,14-14-14z" fill="url(#gold)" filter="url(#soft)"/>
    <path d="M500,54H330M580,54H750" stroke="url(#goldH)" stroke-width="2"/>`;
  const base = svg(`
    <rect x="0" y="0" width="${W}" height="380" fill="url(#topFade)"/>
    <rect x="0" y="1440" width="${W}" height="480" fill="url(#botFade)"/>
    <rect x="18" y="18" width="${W - 36}" height="${H - 36}" fill="none" stroke="url(#goldV)" stroke-width="4"/>
    <rect x="30" y="30" width="${W - 60}" height="${H - 60}" fill="none" stroke="url(#goldV)" stroke-width="1.4" opacity="0.8"/>
    ${deco(0, 0)}${deco(1, 0)}${deco(0, 1)}${deco(1, 1)}
    ${plaque}`,
  `<linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#03130E" stop-opacity="0.82"/><stop offset="1" stop-color="#03130E" stop-opacity="0"/></linearGradient>
   <linearGradient id="botFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#03130E" stop-opacity="0"/><stop offset="0.55" stop-color="#03130E" stop-opacity="0.62"/><stop offset="1" stop-color="#03130E" stop-opacity="0.9"/></linearGradient>`);

  // Gilded baubles hanging inside the top corners (sway from their threads).
  const ornamentsL = svg(`
    ${bauble(140, 250, 80, 40, 'baubleGold', { star: true })}
    ${bauble(214, 250, 150, 30, 'baubleRed')}`);
  const ornamentsR = svg(`
    ${bauble(940, 250, 110, 44, 'baubleRed', { star: true })}
    ${bauble(866, 250, 42, 28, 'baubleGreen')}`);

  reseed(0xA11CE);
  const twinkles = edgeScatter(26, { pad: 20, minGap: 90, top: 280, bottom: 1600 });
  const sparkles = svg(`<g filter="url(#glow)">${twinkles.map(([x, y]) => sparkle(x, y, 6 + rand() * 12)).join('')}</g>`);

  const title = svg(`
    <g filter="url(#soft)">
      ${text('Holiday Party', 540, 1706, 140, SCRIPT, 'url(#gold)')}
      <path d="M300,1790H452M628,1790H780" stroke="url(#goldH)" stroke-width="2.4"/>
      <path d="${STAR4(9)}" transform="translate(286 1790)" fill="url(#gold)"/><path d="${STAR4(9)}" transform="translate(794 1790)" fill="url(#gold)"/>
      ${text('2026', 540, 1804, 40, CINZEL, 'url(#gold)', 'font-weight="700" letter-spacing="14"')}
      ${text('EAT · DRINK · BE MERRY', 540, 1858, 22, JOST, '#E9D29A', 'font-weight="500" letter-spacing="9"')}
    </g>`);
  return { base, ornamentsL, ornamentsR, sparkles, title };
}

/* ═════ 2. Season's Greetings postcard — "With love, <guest>" ═════════════
 * Lettering: guestName, bottom band (y 1680..1824), script, deep red.      */
function postcard() {
  const B = 22;
  const cols = ['#C8202F', '#FFF8EA', '#1E6B45', '#FFF8EA'];
  const strip = (len, tf) => {
    let g = '';
    let i = 0;
    for (let x = -60; x < len + 60; x += 22) g += `<path d="M${x},0H${x + 22}L${x + 22 - B},${B}H${x - B}Z" fill="${cols[i++ % 4]}"/>`;
    return `<g transform="${tf}">${g}</g>`;
  };
  // Photo window: x 60..1020, y 318..1560, rounded.
  const win = 'M84,318H996A24,24 0 0 1 1020,342V1536A24,24 0 0 1 996,1560H84A24,24 0 0 1 60,1536V342A24,24 0 0 1 84,318Z';
  const base = svg(`
    <mask id="hole"><rect width="${W}" height="${H}" fill="#fff"/><path d="${win}" fill="#000"/></mask>
    <g mask="url(#hole)">
      <rect width="${W}" height="${H}" fill="url(#cream)" filter="url(#paper)"/>
      <clipPath id="edge"><path d="M0,0H${W}V${H}H0Z M${B},${B}V${H - B}H${W - B}V${B}Z" clip-rule="evenodd"/></clipPath>
      <g clip-path="url(#edge)">${strip(W, 'translate(0 0)')}${strip(W, `translate(${W} ${H}) rotate(180)`)}${strip(H, `translate(${W} 0) rotate(90)`)}${strip(H, `translate(0 ${H}) rotate(-90)`)}</g>
    </g>
    <path d="${win}" fill="none" stroke="#B8955A" stroke-width="3"/>
    <path d="${win}" fill="none" stroke="#000" stroke-opacity="0.18" stroke-width="10" transform="translate(0 3)"/>
    <!-- bottom: address lines + greeting -->
    <path d="M140,1846H940" stroke="#B8955A" stroke-width="1.6" stroke-dasharray="2 7" stroke-linecap="round"/>
    ${text('With love,', 540, 1664, 64, SCRIPT, '#1E6B45')}
    ${text('MERRY CHRISTMAS &amp; A HAPPY NEW YEAR', 540, 1882, 21, JOST, '#8E1527', 'font-weight="600" letter-spacing="7"')}
    <path d="M330,1606H750" stroke="#C9A04A" stroke-width="1.4"/>
    ${text('POST CARD', 540, 1598, 19, CINZEL, '#9C7B44', 'font-weight="600" letter-spacing="12"')}`);

  const headline = svg(`
    <text x="96" y="100" font-family="${JOST}" font-size="21" font-weight="600" letter-spacing="7" fill="#9C7B44">FROM OUR HOME TO YOURS</text>
    <g filter="url(#soft)">
      <text x="88" y="196" font-family=${SCRIPT} font-size="112" fill="#A3192C">Season’s</text>
      <text x="196" y="286" font-family=${SCRIPT} font-size="112" fill="#A3192C">Greetings</text>
    </g>`.replace(/font-family=('[^']+')/g, 'font-family="$1"'));

  // Perforated postage stamp with a gilded tree, top right.
  const sw = 168, sh = 204;
  let perf = '';
  for (let x = 0; x <= sw; x += 16.8) perf += `<circle cx="${f(x)}" cy="0" r="6"/><circle cx="${f(x)}" cy="${sh}" r="6"/>`;
  for (let y = 0; y <= sh; y += 17) perf += `<circle cx="0" cy="${f(y)}" r="6"/><circle cx="${sw}" cy="${f(y)}" r="6"/>`;
  let tree = '';
  for (let i = 0; i < 4; i++) {
    const w = 30 + i * 16, y0 = 40 + i * 24;
    tree += `<path d="M${sw / 2},${y0}L${sw / 2 + w},${y0 + 44}H${sw / 2 - w}Z" fill="#1E6B45" stroke="#0F3D27" stroke-width="1.5"/>`;
  }
  const lights = [[70, 92, '#FFD25A'], [98, 108, '#E23345'], [62, 128, '#FFF'], [104, 138, '#FFD25A'], [80, 152, '#E23345'], [58, 160, '#FFD25A'], [114, 164, '#FFF']];
  const stamp = svg(`<g transform="translate(838 52) rotate(4)">
    <mask id="perf"><rect x="-10" y="-10" width="${sw + 20}" height="${sh + 20}" fill="#fff"/><g fill="#000">${perf}</g></mask>
    <g filter="url(#soft)"><g mask="url(#perf)">
      <rect width="${sw}" height="${sh}" fill="#FFFBF0"/>
      <rect x="12" y="12" width="${sw - 24}" height="${sh - 54}" fill="#0E2E4A"/>
      ${[[30, 30], [130, 26], [44, 70], [126, 84], [24, 110]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#fff" opacity="0.8"/>`).join('')}
      ${tree}
      ${lights.map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3.6" fill="${c}"/>`).join('')}
      <path d="${STAR5(11)}" transform="translate(${sw / 2} 36)" fill="url(#gold)"/>
      ${text('NOËL', sw / 2, sh - 22, 24, CINZEL, '#8E1527', 'font-weight="700" letter-spacing="4"')}
      ${text('25', 30, sh - 22, 15, JOST, '#1E6B45', 'font-weight="600"')}
    </g></g></g>`);

  // Rubber postmark half over the stamp.
  const postmark = svg(`<g transform="translate(744 222) rotate(-12)" filter="url(#ink)" opacity="0.82">
    <circle r="74" fill="none" stroke="#3A2C4A" stroke-width="4"/>
    <circle r="58" fill="none" stroke="#3A2C4A" stroke-width="1.6"/>
    <path id="pmArc" d="M-64,0A64,64 0 1,1 64,0" fill="none"/>
    <text font-family="${JOST}" font-size="15" font-weight="600" fill="#3A2C4A" letter-spacing="3"><textPath href="#pmArc" startOffset="7%">NORTH POLE · XMAS</textPath></text>
    ${text('DEC 25', 0, 10, 26, CINZEL, '#3A2C4A', 'font-weight="700" letter-spacing="2"')}
    ${text('2026', 0, 36, 15, JOST, '#3A2C4A', 'font-weight="600" letter-spacing="3"')}
    ${[0, 1, 2, 3].map((i) => `<path d="M84,${-30 + i * 20}c20,-10 40,10 60,0s40,10 60,0s40,10 60,0" stroke="#3A2C4A" stroke-width="3.5" fill="none"/>`).join('')}
  </g>`);

  // Holly sprig tucked on the window's lower-left corner.
  const leaf = (x, y, s, rot, c) => `<path d="M0,0C10,-14 6,-20 18,-26C18,-18 28,-16 30,-22C34,-12 30,-6 40,0C30,6 34,12 30,22C28,16 18,18 18,26C6,20 10,14 0,0Z" transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" fill="${c}" stroke="#0C3A22" stroke-width="1.2"/>`;
  const sprig = (x, y, flip) => `<g transform="translate(${x} ${y}) scale(${flip ? -1 : 1} 1)" filter="url(#shadow)">
    ${leaf(0, 0, 2.3, -20, '#1E6B45')}${leaf(0, 0, 2.1, -78, '#2A8257')}${leaf(0, 0, 1.9, 30, '#17583A')}
    <circle cx="10" cy="-6" r="13" fill="url(#baubleRed)"/><circle cx="-12" cy="8" r="11" fill="url(#baubleRed)"/><circle cx="14" cy="16" r="10" fill="url(#baubleRed)"/>
  </g>`;
  const holly = svg(`${sprig(72, 1548, false)}${sprig(1008, 330, true)}`);

  reseed(0x50511);
  const pts = edgeScatter(18, { pad: 10, minGap: 85, top: 340, bottom: 1300, left: 70, right: 1010 });
  const snow = svg(pts.map(([x, y]) => (rand() < 0.45
    ? flake(x, y, 9 + rand() * 12, 2.2, 0.9, rand() * 60)
    : `<circle cx="${f(x)}" cy="${f(y)}" r="${f(4 + rand() * 6)}" fill="url(#snowDot)"/>`)).join(''));
  return { base, headline, stamp, postmark, holly, snow };
}

/* ═════ 3. Best End of Year Party — the award cover ═══════════════════════
 * Lettering: eventText, bottom band, label caps, gold ("presented to").    */
function bestParty() {
  const laurel = (flip) => {
    // Gilded laurel branch rising up one side from the bottom corner.
    let leaves = '';
    const pts = [];
    // A gentle arc: out towards the edge, then curling back in at the tip.
    const N = 16;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      pts.push([150 - 70 * Math.sin(t * Math.PI * 0.85) + t * 24, 1850 - t * 520]);
    }
    const stem = 'M' + pts.map(([x, y]) => `${f(x)},${f(y)}`).join('L');
    // Almond leaves in pairs, pointing up the stem at ±34°, shrinking to the tip.
    const LEAF = 'M0,0C12,-11 32,-12 52,0C32,12 12,11 0,0Z';
    pts.forEach(([x, y], i) => {
      if (i === 0) return;
      const [px, py] = pts[i - 1];
      const ang = (Math.atan2(y - py, x - px) * 180) / Math.PI;
      const s = 1.15 - (i / N) * 0.45;
      for (const side of [-1, 1]) {
        leaves += `<path d="${LEAF}" transform="translate(${f(x)} ${f(y)}) rotate(${f(ang + side * 34)}) scale(${f(s)})" fill="url(#gold)" stroke="#7A4E12" stroke-width="0.9"/>`;
        leaves += `<path d="M4,0H44" transform="translate(${f(x)} ${f(y)}) rotate(${f(ang + side * 34)}) scale(${f(s)})" stroke="#8A5A16" stroke-width="1" opacity="0.6"/>`;
      }
    });
    leaves += `<path d="${LEAF}" transform="translate(${f(pts[N][0])} ${f(pts[N][1])}) rotate(-90) scale(0.8)" fill="url(#gold)" stroke="#7A4E12" stroke-width="0.9"/>`;
    // A few berries along the branch.
    for (const k of [3, 7, 11]) leaves += `<circle cx="${f(pts[k][0] + 16)}" cy="${f(pts[k][1] - 10)}" r="7" fill="url(#baubleRed)"/>`;
    const top = pts[pts.length - 1];
    return `<g transform="${flip ? `translate(${W} 0) scale(-1 1)` : ''}" filter="url(#soft)">
      <path d="${stem}" stroke="url(#goldV)" stroke-width="5" fill="none" stroke-linecap="round"/>${leaves}
      <circle cx="${f(top[0])}" cy="${f(top[1] - 6)}" r="7" fill="url(#gold)"/></g>`;
  };
  const base = svg(`
    <rect x="0" y="0" width="${W}" height="470" fill="url(#bpTop)"/>
    <rect x="0" y="1380" width="${W}" height="540" fill="url(#bpBot)"/>
    <rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="10" fill="none" stroke="url(#goldV)" stroke-width="5"/>
    ${laurel(false)}${laurel(true)}
    <path d="M300,1696H780" stroke="url(#goldH)" stroke-width="1.6" opacity="0.8"/>
    <path d="M300,1810H780" stroke="url(#goldH)" stroke-width="1.6" opacity="0.8"/>
    ${text('PRESENTED TO', 540, 1672, 22, JOST, '#EFD89A', 'font-weight="600" letter-spacing="9"')}
    <g transform="translate(540 1866)">${[-2, -1, 0, 1, 2].map((i) => `<path d="${STAR5(i === 0 ? 15 : 11)}" transform="translate(${i * 40} 0)" fill="url(#gold)"/>`).join('')}</g>`,
  `<linearGradient id="bpTop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14040A" stop-opacity="0.92"/><stop offset="0.6" stop-color="#14040A" stop-opacity="0.55"/><stop offset="1" stop-color="#14040A" stop-opacity="0"/></linearGradient>
   <linearGradient id="bpBot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14040A" stop-opacity="0"/><stop offset="0.5" stop-color="#14040A" stop-opacity="0.7"/><stop offset="1" stop-color="#14040A" stop-opacity="0.94"/></linearGradient>`);

  const spotlights = svg(`<g opacity="0.5" filter="url(#beamBlur)">
      <path d="M-40,-20L120,-20L520,1500L180,1500Z" fill="url(#beamL)"/>
      <path d="M960,-20L1120,-20L900,1500L560,1500Z" fill="url(#beamR)"/></g>`,
  `<linearGradient id="beamL" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#FFF4D2" stop-opacity="0.55"/><stop offset="0.6" stop-color="#FFE6A8" stop-opacity="0.08"/><stop offset="1" stop-color="#FFE6A8" stop-opacity="0"/></linearGradient>
   <filter id="beamBlur" x="-20%" y="-5%" width="140%" height="110%"><feGaussianBlur stdDeviation="22"/></filter>
   <linearGradient id="beamR" x1="1" y1="0" x2="0.7" y2="1"><stop offset="0" stop-color="#FFF4D2" stop-opacity="0.55"/><stop offset="0.6" stop-color="#FFE6A8" stop-opacity="0.08"/><stop offset="1" stop-color="#FFE6A8" stop-opacity="0"/></linearGradient>`);

  const masthead = svg(`
    ${text('★  THE ANNUAL AWARD FOR  ★', 540, 96, 24, JOST, '#F3DFA6', 'font-weight="600" letter-spacing="8"')}
    <g filter="url(#shadow)">
      <text x="540" y="214" text-anchor="middle" font-family="${ABRIL}" font-size="104" fill="#5C3A0C" letter-spacing="1" transform="translate(0 5)">BEST END OF YEAR</text>
      <text x="540" y="214" text-anchor="middle" font-family="${ABRIL}" font-size="104" fill="url(#goldV)" letter-spacing="1">BEST END OF YEAR</text>
    </g>
    <g filter="url(#soft)">
      <path d="M150,262H360M720,262H930" stroke="url(#goldH)" stroke-width="2.4"/>
      ${text('Party', 540, 322, 142, SCRIPT, '#FFF1C9')}
    </g>`);

  // Award rosette, right side, swaying from its pin.
  let petals = '';
  for (let i = 0; i < 24; i++) petals += `<path d="M0,-70L9,-56L-9,-56Z" transform="rotate(${i * 15})" fill="${i % 2 ? '#B01E2E' : '#D8394A'}"/>`;
  const rosette = svg(`<g transform="translate(978 486)" filter="url(#shadow)">
      <path d="M-30,30L-58,190L-34,170L-14,200L-2,40Z" fill="url(#satinV)"/>
      <path d="M30,30L58,190L34,170L14,200L2,40Z" fill="url(#satinV)"/>
      <circle r="66" fill="#9A1424"/>${petals}
      <circle r="50" fill="url(#gold)"/><circle r="42" fill="none" stroke="#7A4E12" stroke-width="1.6"/>
      ${text('2026', 0, -12, 16, JOST, '#5C3A0C', 'font-weight="600" letter-spacing="3"')}
      ${text('No.1', 0, 22, 34, ABRIL, '#5C3A0C')}
    </g>`);

  reseed(0xC0FE77);
  const cols = ['url(#gold)', '#E23345', '#FFF3D6', 'url(#goldH)', '#C9952F'];
  const conf = edgeScatter(70, { pad: 0, minGap: 46, top: 340, bottom: 1640, left: 34, right: 1046, avoid: (x, y) => x > 900 && y > 400 && y < 720 });
  const confetti = svg(conf.map(([x, y]) => {
    const c = cols[Math.floor(rand() * cols.length)];
    const r = rand() * 180;
    return rand() < 0.65
      ? `<rect x="-4" y="-11" width="8" height="22" rx="1.5" fill="${c}" transform="translate(${f(x)} ${f(y)}) rotate(${f(r)})"/>`
      : `<circle cx="${f(x)}" cy="${f(y)}" r="${f(4 + rand() * 4)}" fill="${c}"/>`;
  }).join(''));
  return { base, spotlights, masthead, rosette, confetti };
}

/* ═════ 4. Cozy Knit — a fair-isle sweater border ═════════════════════════ */
const GLYPH = {
  H: ['X...X', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'],
  O: ['.XXX.', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};
const FLAKE7 = ['...X...', '.X.X.X.', '..XXX..', 'XXX.XXX', '..XXX..', '.X.X.X.', '...X...'];
const TREE7 = ['...X...', '..XXX..', '.XXXXX.', '..XXX..', '.XXXXX.', 'XXXXXXX', '...X...'];
function knit() {
  const C = 20; // stitch size
  const COLS = W / C; // 54
  const RED = 'r', CREAM = 'c', GREEN = 'g', DARK = 'd';
  const grid = new Map(); // "col,row" -> colour (rows in absolute stitch rows)
  const put = (c, r, col) => grid.set(`${c},${r}`, col);
  const rowsTop = 15, rowsBot = 18, totalRows = H / C; // 96
  const fillRow = (r, col) => { for (let c = 0; c < COLS; c++) put(c, r, col); };
  const tri = (r0, up, col, bg) => {
    for (let k = 0; k < 3; k++) for (let c = 0; c < COLS; c++) {
      const m = c % 6; const kk = up ? k : 2 - k;
      put(c, r0 + k, (kk === 0 ? m === 2 : kk === 1 ? m >= 1 && m <= 3 : m <= 4) ? col : bg);
    }
  };
  const motifRow = (r0, motifs, fg, bg, offset = 1) => {
    for (let k = 0; k < 7; k++) for (let c = 0; c < COLS; c++) {
      const m = (c - offset + 54) % 9; const which = motifs[Math.floor(((c - offset + 54) % 54) / 9) % motifs.length];
      put(c, r0 + k, m < 7 && which[k][m] === 'X' ? fg : bg);
    }
  };
  // TOP band
  fillRow(0, DARK); fillRow(1, DARK); // ribbed hem (drawn as rib below)
  fillRow(2, CREAM); fillRow(3, RED);
  tri(4, true, GREEN, RED);
  fillRow(7, CREAM);
  motifRow(8, [FLAKE7, TREE7], CREAM, RED);
  fillRow(15 - 0, RED); // row 15 (part of the soft edge)
  for (let c = 0; c < COLS; c++) put(c, 14, c % 2 ? CREAM : RED);
  // BOTTOM band (rows 78..95)
  const b0 = totalRows - rowsBot; // 78
  for (let c = 0; c < COLS; c++) put(c, b0, c % 2 ? CREAM : RED);
  fillRow(b0 + 1, RED);
  const word = 'HO HO HO';
  const startC = Math.floor((COLS - (word.length * 6 - 1)) / 2);
  for (let k = 0; k < 7; k++) for (let c = 0; c < COLS; c++) put(c, b0 + 2 + k, RED);
  [...word].forEach((ch, i) => GLYPH[ch].forEach((row, k) => [...row].forEach((v, m) => { if (v === 'X') put(startC + i * 6 + m, b0 + 2 + k, CREAM); })));
  fillRow(b0 + 9, RED);
  tri(b0 + 10, false, GREEN, RED);
  fillRow(b0 + 13, CREAM);
  fillRow(b0 + 14, RED);
  for (let r = b0 + 15; r < totalRows; r++) fillRow(r, DARK);
  // SIDES: two red columns with a cream dot every other row.
  for (let r = rowsTop; r < b0; r++) for (const c of [0, 1, COLS - 2, COLS - 1]) put(c, r, (c === 1 || c === COLS - 2) && r % 3 === 0 ? CREAM : RED);

  const leg = 'M10.4,20.5C5,17.5 -0.4,10 0.6,1.8C1.4,-0.6 5.2,-0.4 7.4,2.2C10.2,6 11,13.5 10.4,20.5Z';
  const stitch = (id, light, mid, darkC) => `
    <linearGradient id="${id}G" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="0.55" stop-color="${mid}"/><stop offset="1" stop-color="${darkC}"/></linearGradient>
    <g id="${id}"><path d="${leg}" fill="url(#${id}G)"/><path d="${leg}" fill="url(#${id}G)" transform="translate(20 0) scale(-1 1)"/>
      <path d="M4,4C5,8 7,12 9,15" stroke="#fff" stroke-opacity="0.22" stroke-width="1.1" fill="none"/>
      <path d="M16,4C15,8 13,12 11,15" stroke="#fff" stroke-opacity="0.14" stroke-width="1.1" fill="none"/></g>`;
  const defs = stitch('sr', '#E8495A', '#B5192A', '#6E0A16') + stitch('sc', '#FFFFFF', '#F1E7D2', '#BFAF90')
    + stitch('sg', '#3E9A6A', '#1D6440', '#0B3020') + stitch('sd', '#C02434', '#8C1020', '#4A0510');
  const ID = { r: 'sr', c: 'sc', g: 'sg', d: 'sd' };
  let uses = '';
  for (const [k, col] of grid) {
    const [c, r] = k.split(',').map(Number);
    uses += `<use href="#${ID[col]}" x="${c * C}" y="${r * C}"/>`;
  }
  // Rib hems: vertical ribs over the dark rows (top 2 rows, bottom 3 rows).
  const ribs = (y0, rows) => {
    let s = '';
    for (let c = 0; c < COLS * 2; c++) s += `<rect x="${c * 10 + 1}" y="${y0}" width="8" height="${rows * C}" rx="4" fill="url(#rib)"/>`;
    return s;
  };
  const band = svg(`<g filter="url(#wool)">
      <rect x="0" y="0" width="${W}" height="${rowsTop * C}" fill="#5E0812"/>
      <rect x="0" y="${b0 * C}" width="${W}" height="${rowsBot * C}" fill="#5E0812"/>
      <rect x="0" y="${rowsTop * C}" width="${2 * C}" height="${(b0 - rowsTop) * C}" fill="#5E0812"/>
      <rect x="${W - 2 * C}" y="${rowsTop * C}" width="${2 * C}" height="${(b0 - rowsTop) * C}" fill="#5E0812"/>
      ${uses}${ribs(0, 2)}${ribs((b0 + 15) * C, 3)}
    </g>`,
  `${defs}<linearGradient id="rib" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5A0712"/><stop offset="0.5" stop-color="#C4283A"/><stop offset="1" stop-color="#5A0712"/></linearGradient>`);

  // Jingle bells on red yarn under the top band (sway).
  const bell = (x, y, len, r) => `<g>
    <path d="M${x},${y}C${x - 8},${y + len * 0.4} ${x + 8},${y + len * 0.7} ${x},${y + len}" stroke="#B5192A" stroke-width="5" fill="none" stroke-linecap="round"/>
    <g filter="url(#soft)"><circle cx="${x}" cy="${y + len + r}" r="${r}" fill="url(#baubleGold)"/>
      <path d="M${x - r * 0.55},${y + len + r * 1.2}H${x + r * 0.55}" stroke="#4A2E08" stroke-width="${r * 0.14}" stroke-linecap="round"/>
      <circle cx="${x}" cy="${y + len + r * 1.48}" r="${r * 0.14}" fill="#4A2E08"/>
      <ellipse cx="${x - r * 0.35}" cy="${y + len + r * 0.6}" rx="${r * 0.22}" ry="${r * 0.12}" fill="#fff" opacity="0.7" transform="rotate(-30 ${x - r * 0.35} ${y + len + r * 0.6})"/></g>
    <path d="M${x - 18},${y + len - 2}c6,-10 12,-10 18,0c6,-10 12,-10 18,0" stroke="#1D6440" stroke-width="7" fill="none" stroke-linecap="round"/></g>`;
  const bellsL = svg(`${bell(110, 300, 70, 30)}${bell(176, 300, 140, 24)}`);
  const bellsR = svg(`${bell(970, 300, 100, 32)}${bell(904, 300, 40, 22)}`);

  reseed(0x5EA7E2);
  const pts = edgeScatter(30, { pad: 10, minGap: 80, top: 320, bottom: 1550, left: 50, right: 1030 });
  const snow = svg(pts.map(([x, y]) => (rand() < 0.35
    ? flake(x, y, 8 + rand() * 10, 2, 0.85, rand() * 60)
    : `<circle cx="${f(x)}" cy="${f(y)}" r="${f(3.5 + rand() * 6)}" fill="url(#snowDot)"/>`)).join(''));
  return { band, bellsL, bellsR, snow };
}

/* ═════ 5. Gift Wrapped — the guest is the present ════════════════════════ */
function giftWrap() {
  // Wrapping paper: deep green with a gilded star + dot repeat.
  const paperDefs = `
    <pattern id="wrap" width="120" height="120" patternUnits="userSpaceOnUse">
      <rect width="120" height="120" fill="#0F3B2C"/>
      <rect width="120" height="120" fill="url(#wrapSheen)"/>
      <path d="${STAR5(16)}" transform="translate(30 30) rotate(8)" fill="url(#gold)"/>
      <path d="${STAR5(10)}" transform="translate(90 92) rotate(-12)" fill="url(#gold)"/>
      <circle cx="92" cy="26" r="3.2" fill="#E9C46A"/><circle cx="26" cy="92" r="3.2" fill="#E9C46A"/>
      <circle cx="60" cy="62" r="2" fill="#F6E2A8"/>
      <path d="M0,60H6M114,60H120M60,0V6M60,114V120" stroke="#E9C46A" stroke-width="1" opacity="0.5"/>
    </pattern>
    <linearGradient id="wrapSheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.06"/><stop offset="1" stop-color="#000" stop-opacity="0.1"/></linearGradient>`;
  // Window: x 64..1016, y 330..1680.
  const win = 'M96,330H984A32,32 0 0 1 1016,362V1648A32,32 0 0 1 984,1680H96A32,32 0 0 1 64,1648V362A32,32 0 0 1 96,330Z';
  const paper = svg(`
    <mask id="gHole"><rect width="${W}" height="${H}" fill="#fff"/><path d="${win}" fill="#000"/></mask>
    <g mask="url(#gHole)" filter="url(#shadow)"><rect width="${W}" height="${H}" fill="url(#wrap)"/>
      <rect width="${W}" height="${H}" fill="url(#vign)"/></g>
    <path d="${win}" fill="none" stroke="url(#goldV)" stroke-width="5"/>
    <rect x="96" y="1716" width="888" height="178" rx="30" fill="#04201A" opacity="0.8"/>
    <rect x="106" y="1726" width="868" height="158" rx="24" fill="none" stroke="url(#goldH)" stroke-width="1.6" opacity="0.8"/>`,
  `${paperDefs}<radialGradient id="vign" cx="0.5" cy="0.5" r="0.75"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.35"/></radialGradient>`);

  // Satin ribbon across the top band, under the bow.
  const ribbon = svg(`<g filter="url(#shadow)">
      <rect x="0" y="136" width="${W}" height="84" fill="url(#satin)"/>
      <path d="M0,146H${W}M0,210H${W}" stroke="#FFD0D5" stroke-opacity="0.35" stroke-width="1.5"/>
    </g>`);

  // The bow: two looped wings, a knot, two tails falling onto the photo edge.
  const bow = svg(`<g transform="translate(540 178) scale(1.3)" filter="url(#shadow)">
      <path d="M-24,10C-60,70 -96,120 -128,176L-88,164L-80,204C-54,140 -34,80 -6,22Z" fill="url(#satinV)"/>
      <path d="M24,10C60,70 96,120 128,176L88,164L80,204C54,140 34,80 6,22Z" fill="url(#satinV)"/>
      <path d="M-20,-8C-80,-92 -238,-110 -246,-20C-252,52 -120,52 -22,12Z" fill="url(#bowL)"/>
      <path d="M-34,-6C-90,-58 -190,-70 -200,-22C-206,16 -120,20 -40,6Z" fill="#7E0E1A" opacity="0.55"/>
      <path d="M20,-8C80,-92 238,-110 246,-20C252,52 120,52 22,12Z" fill="url(#bowR)"/>
      <path d="M34,-6C90,-58 190,-70 200,-22C206,16 120,20 40,6Z" fill="#7E0E1A" opacity="0.55"/>
      <path d="M-44,-14C-100,-58 -180,-70 -226,-30" stroke="#FFC2C8" stroke-opacity="0.5" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M44,-14C100,-58 180,-70 226,-30" stroke="#FFC2C8" stroke-opacity="0.4" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M-60,14C-110,26 -170,26 -214,8" stroke="#5E0812" stroke-opacity="0.45" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M60,14C110,26 170,26 214,8" stroke="#5E0812" stroke-opacity="0.45" stroke-width="5" fill="none" stroke-linecap="round"/>
      <rect x="-40" y="-40" width="80" height="78" rx="26" fill="url(#satin)"/>
      <path d="M-26,-26C-10,-34 10,-34 26,-26" stroke="#FFC2C8" stroke-opacity="0.6" stroke-width="4" fill="none" stroke-linecap="round"/>
    </g>`,
  `<linearGradient id="bowL" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8E1020"/><stop offset="0.35" stop-color="#E5394A"/><stop offset="0.55" stop-color="#FF8995"/><stop offset="1" stop-color="#9C1325"/></linearGradient>
   <linearGradient id="bowR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8E1020"/><stop offset="0.35" stop-color="#E5394A"/><stop offset="0.55" stop-color="#FF8995"/><stop offset="1" stop-color="#9C1325"/></linearGradient>`);

  // Gift tag on a gold cord, hanging right of the bow.
  const tag = svg(`<g>
      <path d="M700,200C730,236 760,252 790,262" stroke="url(#goldH)" stroke-width="3.5" fill="none"/>
      <g transform="translate(790 262) rotate(16) scale(1.3)" filter="url(#shadow)">
        <path d="M0,0L34,-30H190V30H34Z" fill="url(#cream)" stroke="#C9A04A" stroke-width="2.5"/>
        <circle cx="26" cy="0" r="7" fill="#0F3B2C" stroke="#C9A04A" stroke-width="2"/>
        <text x="114" y="-4" text-anchor="middle" font-family="${SCRIPT}" font-size="34" fill="#A3192C">Do not open</text>
        <text x="114" y="20" text-anchor="middle" font-family="${JOST}" font-size="13" font-weight="600" letter-spacing="3" fill="#1E6B45">UNTIL DEC 25</text>
      </g></g>`);

  const title = svg(`<g filter="url(#soft)">
      ${text('Merry Christmas', 540, 1812, 120, SCRIPT, 'url(#gold)')}
      ${text('UNWRAP THE MAGIC', 540, 1890, 20, JOST, '#F3DFA6', 'font-weight="600" letter-spacing="10"')}
    </g>`);

  reseed(0x91F7);
  const pts = edgeScatter(16, { pad: 0, minGap: 120, top: 360, bottom: 1660, left: 60, right: 1020 });
  const sparkles = svg(`<g filter="url(#glow)">${pts.map(([x, y]) => sparkle(x, y, 7 + rand() * 11, '#FFF1C9')).join('')}</g>`);
  return { paper, ribbon, bow, tag, title, sparkles };
}

export const frames = {
  'xmas-office-party': officeParty(),
  'xmas-postcard': postcard(),
  'xmas-best-party': bestParty(),
  'xmas-knit': knit(),
  'xmas-gift-wrap': giftWrap(),
};
