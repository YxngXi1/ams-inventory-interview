// Line illustrations for each item, used until real photos are added.
// To use a real photo instead, add `photo: '/photos/table.jpg'` to the item in seed.js.
// All drawings share one style: 3px AMS-blue strokes with yellow or red fills.

const B = '#0051A5', Y = '#FFC710', R = '#EF1829';
const svg = (inner) =>
  `<svg viewBox="0 0 160 100" fill="none" stroke="${B}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
     <line x1="18" y1="86" x2="142" y2="86" stroke="${B}" stroke-opacity=".18"/>${inner}</svg>`;

const ICONS = {
  table: svg(`
    <rect x="26" y="36" width="108" height="9" rx="2" fill="${Y}"/>
    <path d="M38 45 L30 84 M38 45 L50 84 M122 45 L130 84 M122 45 L110 84"/>`),

  chair: svg(`
    <rect x="58" y="14" width="42" height="26" rx="5" fill="${Y}"/>
    <path d="M62 40 L56 84 M96 40 L104 84"/>
    <path d="M52 58 H108" stroke-width="5"/>
    <path d="M60 58 L96 84 M100 58 L64 84" stroke-opacity=".55"/>`),

  bbq: svg(`
    <path d="M46 46 A34 22 0 0 1 114 46 Z" fill="${R}" stroke="${B}"/>
    <path d="M46 50 H114 A34 20 0 0 1 46 50 Z" fill="${Y}"/>
    <path d="M80 24 V20 M72 20 H88"/>
    <path d="M60 66 L52 84 M100 66 L108 84 M80 70 V84"/>
    <circle cx="52" cy="84" r="3.5" fill="#fff"/><circle cx="108" cy="84" r="3.5" fill="#fff"/>
    <rect x="122" y="60" width="14" height="24" rx="6" fill="#fff"/>`),

  scaffold: svg(`
    <rect x="44" y="14" width="72" height="70" fill="#fff"/>
    <path d="M44 37 H116 M44 60 H116"/>
    <path d="M44 14 L116 37 M116 37 L44 60 M44 60 L116 84" stroke="${Y}" stroke-width="4"/>
    <path d="M38 14 H122" stroke-width="5"/>`),

  speaker: svg(`
    <rect x="56" y="8" width="48" height="54" rx="4" fill="${Y}"/>
    <circle cx="80" cy="24" r="7" fill="#fff"/><circle cx="80" cy="45" r="11" fill="#fff"/><circle cx="80" cy="45" r="3" fill="${B}"/>
    <path d="M80 62 V72 M80 72 L62 86 M80 72 L98 86 M80 72 V86"/>`),

  cone: svg(`
    <path d="M70 18 H90 L106 78 H54 Z" fill="${R}"/>
    <path d="M65 40 H95 L99 54 H61 Z" fill="#fff" stroke="none"/>
    <path d="M70 18 H90 L106 78 H54 Z"/>
    <rect x="44" y="78" width="72" height="8" rx="2" fill="${R}"/>`),

  tent: svg(`
    <path d="M30 36 L80 14 L130 36 Z" fill="${Y}"/>
    <path d="M30 36 Q38 44 46 36 Q54 44 63 36 Q71 44 80 36 Q89 44 97 36 Q106 44 114 36 Q122 44 130 36" fill="#fff"/>
    <path d="M34 40 V84 M126 40 V84"/>`),

  cord: svg(`
    <ellipse cx="70" cy="52" rx="34" ry="24" fill="#fff"/>
    <ellipse cx="70" cy="52" rx="24" ry="16"/>
    <ellipse cx="70" cy="52" rx="13" ry="8" fill="${Y}"/>
    <path d="M104 52 C118 52 116 74 128 74"/>
    <rect x="126" y="66" width="16" height="16" rx="3" fill="${Y}"/>
    <path d="M142 70 h6 M142 78 h6"/>`),

  megaphone: svg(`
    <path d="M46 42 L104 20 V80 L46 58 Z" fill="${Y}"/>
    <rect x="34" y="40" width="12" height="20" rx="3" fill="#fff"/>
    <path d="M62 64 L68 84 H78 L74 68"/>
    <path d="M114 40 q6 10 0 20 M122 34 q10 16 0 32" stroke="${R}"/>`),
};

function itemArt(item) {
  if (item.photo) return `<img src="${item.photo}" alt="${item.name}" loading="lazy">`;
  return ICONS[item._id] || ICONS.table;
}

// The pickup bay with six roll-up doors. Doors handed to you are yellow.
function bayArt(doors = []) {
  const ids = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'];
  const doorSvg = ids.map((d, i) => {
    const x = 18 + i * 44, mine = doors.includes(d);
    const slats = [0, 1, 2, 3, 4].map((k) => `<line x1="${x + 5}" x2="${x + 31}" y1="${62 + k * 9}" y2="${62 + k * 9}" stroke="${mine ? B : '#fff'}" stroke-opacity="${mine ? .35 : .5}" stroke-width="2"/>`).join('');
    return `<rect x="${x}" y="54" width="36" height="66" fill="${mine ? Y : '#8E9AAD'}"/>${slats}
      <text x="${x + 18}" y="48" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" font-family="Open Sans, sans-serif">${d}</text>`;
  }).join('');
  return `<svg viewBox="0 0 300 140" role="img" aria-label="Bay C with doors ${doors.join(', ') || 'C1 to C6'}">
    <rect width="300" height="140" fill="#163A66"/>
    <path d="M0 0 H300 V28 H0 Z" fill="${B}"/>
    <text x="14" y="19" font-size="11" font-weight="800" letter-spacing="1.5" fill="#fff" font-family="Open Sans, sans-serif">BAY C · ORIENTATION LOCKER</text>
    <path d="M232 6 h20 l-6 16 h-20 Z" fill="${Y}"/><path d="M256 6 h20 l-6 16 h-20 Z" fill="${R}"/>
    ${doorSvg}
    <rect y="120" width="300" height="20" fill="#2A2F38"/>
    <path d="M20 130 h20 M60 130 h20 M100 130 h20 M140 130 h20 M180 130 h20 M220 130 h20 M260 130 h20" stroke="${Y}" stroke-width="2"/>
  </svg>`;
}
