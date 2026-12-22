
/* ──────────────────────────────────────────────────────────────
   MengBot FLOW · 原创矢量样例画幅（轻食暖色）
   每一个函数返回独立的内联 SVG；uid 保证同一画幅多实例的渐变 id 不冲突。
   ────────────────────────────────────────────────────────────── */
function artLightA(uid = 'x') {
  const u = `la-${uid}`;
  const slices = [];
  const fan = [
    [492, 158, -5, .73], [477, 170, -11, .79], [462, 184, -17, .84],
    [447, 197, -23, .89], [432, 213, -28, .95]
  ];
  fan.forEach(([x, y, rot, sc], i) => {
    slices.push(`
    <g transform="translate(${x} ${y}) rotate(${rot}) scale(${sc})">
      <path d="M-105 -12 C-95 -43 -54 -54 -12 -52 C34 -51 77 -39 102 -17 C117 -4 112 22 92 32 C66 46 16 48 -25 44 C-63 41 -99 30 -111 12 C-117 2 -112 -5 -105 -12Z" fill="url(#${u}-chicken)" stroke="#984719" stroke-width="2.4" filter="url(#${u}-soft)"/>
      <g clip-path="url(#${u}-sliceclip)" opacity="${i === 4 ? .9 : .72}">
        <path d="M-75 -58 C-35 -31 17 -2 58 50" fill="none" stroke="#813612" stroke-width="7" opacity=".58" stroke-linecap="round"/>
        <path d="M-22 -60 C22 -32 67 -2 112 32" fill="none" stroke="#813612" stroke-width="6" opacity=".5" stroke-linecap="round"/>
        <path d="M-126 -11 C-62 0 29 20 109 16" fill="none" stroke="#813612" stroke-width="6" opacity=".46" stroke-linecap="round"/>
        <path d="M-98 -29 C-50 -17 20 1 82 -7" fill="none" stroke="#ffe2a1" stroke-width="2" opacity=".52" stroke-linecap="round"/>
        <path d="M-81 22 C-43 30 6 36 48 31" fill="none" stroke="#ffd27a" stroke-width="1.8" opacity=".43" stroke-linecap="round"/>
      </g>
      <g fill="#f2b64a" opacity=".9">
        <ellipse cx="-24" cy="18" rx="17" ry="5" transform="rotate(-12 -24 18)"/>
        <ellipse cx="48" cy="-26" rx="13" ry="4" transform="rotate(-12 48 -26)" opacity=".8"/>
      </g>
      <g fill="#376b2d">
        <ellipse cx="26" cy="20" rx="3.4" ry="1.9" transform="rotate(28 26 20)"/>
        <ellipse cx="46" cy="8" rx="2.8" ry="1.6" transform="rotate(-20 46 8)"/>
        <ellipse cx="-42" cy="31" rx="3" ry="1.7" transform="rotate(12 -42 31)"/>
        <ellipse cx="62" cy="23" rx="2.4" ry="1.4"/>
      </g>
      <g fill="#fff2c9" opacity=".62">
        <circle cx="-58" cy="-32" r="1.5"/><circle cx="-12" cy="-36" r="1.1"/>
        <circle cx="26" cy="30" r="1.3"/><circle cx="70" cy="-22" r="1.2"/>
      </g>
    </g>`);
  });
  const leaf = (x, y, rot, sc, fill, op = 1) => `
    <g transform="translate(${x} ${y}) rotate(${rot}) scale(${sc})" opacity="${op}">
      <path d="M0 0 C18 -24 48 -27 68 0 C48 24 18 22 0 0Z" fill="${fill}"/>
      <path d="M5 0 Q33 -4 62 0" fill="none" stroke="#d4ee9f" stroke-width="1.5" opacity=".55"/>
      <path d="M20 -2 L30 -12 M33 -2 L45 -10 M23 3 L36 12 M38 3 L50 8" fill="none" stroke="#d4ee9f" stroke-width="1" opacity=".32"/>
    </g>`;
  return `
  <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" role="img" aria-label="香煎鸡胸食帖样例画面">
    <defs>
      <linearGradient id="${u}-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#a13323"/><stop offset=".42" stop-color="#da6231"/><stop offset="1" stop-color="#f6a64f"/>
      </linearGradient>
      <radialGradient id="${u}-sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe1a3" stop-opacity=".42"/><stop offset="1" stop-color="#ffc56c" stop-opacity="0"/></radialGradient>
      <radialGradient id="${u}-plate" cx=".4" cy=".34" r=".72"><stop offset="0" stop-color="#fffdf4"/><stop offset=".6" stop-color="#f9ebd0"/><stop offset="1" stop-color="#e6c393"/></radialGradient>
      <radialGradient id="${u}-well" cx=".46" cy=".4" r=".64"><stop offset="0" stop-color="#fff6df"/><stop offset="1" stop-color="#f0d4a2"/></radialGradient>
      <linearGradient id="${u}-chicken" x1="0" y1="0" x2=".22" y2="1"><stop offset="0" stop-color="#ffdf8e"/><stop offset=".42" stop-color="#eca347"/><stop offset="1" stop-color="#b35b24"/></linearGradient>
      <radialGradient id="${u}-tomato" cx=".36" cy=".3" r=".75"><stop offset="0" stop-color="#ff9a70"/><stop offset=".5" stop-color="#f45539"/><stop offset="1" stop-color="#b7221d"/></radialGradient>
      <radialGradient id="${u}-lemon" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#fff7a6"/><stop offset=".68" stop-color="#ffdd55"/><stop offset="1" stop-color="#eab632"/></radialGradient>
      <radialGradient id="${u}-leaf" cx=".25" cy=".2" r=".9"><stop offset="0" stop-color="#b4df73"/><stop offset="1" stop-color="#4a9343"/></radialGradient>
      <filter id="${u}-soft" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="5" stdDeviation="5" flood-color="#5b1c0b" flood-opacity=".38"/></filter>
      <filter id="${u}-shadow" x="-40%" y="-40%" width="180%" height="200%"><feGaussianBlur stdDeviation="11"/></filter>
      <clipPath id="${u}-sliceclip"><path d="M-105 -12 C-95 -43 -54 -54 -12 -52 C34 -51 77 -39 102 -17 C117 -4 112 22 92 32 C66 46 16 48 -25 44 C-63 41 -99 30 -111 12 C-117 2 -112 -5 -105 -12Z"/></clipPath>
      <clipPath id="${u}-plateclip"><circle cx="456" cy="188" r="139"/></clipPath>
      <linearGradient id="${u}-drizzle" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7b3617"/><stop offset="1" stop-color="#4f1e0c"/></linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#${u}-bg)"/>
    <circle cx="482" cy="168" r="244" fill="url(#${u}-sun)"/>
    <path d="M0 0 H245 Q150 105 0 174Z" fill="#7b201d" opacity=".2"/>
    <path d="M0 360 V282 Q145 242 278 360Z" fill="#5d180e" opacity=".2"/>
    <g opacity=".22" fill="none" stroke="#ffe2ba" stroke-width="1.2">
      <circle cx="38" cy="304" r="4"/><circle cx="54" cy="304" r="4"/><circle cx="70" cy="304" r="4"/>
      <path d="M40 324H132" stroke-linecap="round"/>
    </g>
    <!-- editorial copy -->
    <g font-family="'Microsoft YaHei UI','PingFang SC','Noto Sans SC',sans-serif">
      <rect x="38" y="32" width="154" height="27" rx="13.5" fill="#541b12" opacity=".46"/>
      <rect x="38" y="32" width="154" height="27" rx="13.5" fill="none" stroke="#ffe1b5" stroke-opacity=".38"/>
      <circle cx="52" cy="45.5" r="3" fill="#ffd28b"/>
      <text x="62" y="50" fill="#ffe6c3" font-size="11.5" font-weight="600" letter-spacing="1.6">轻食灵感 · VOL.01</text>
      <text x="36" y="127" fill="#fff8e9" font-size="59" font-weight="800" letter-spacing="1.5">香煎鸡胸</text>
      <path d="M39 147 Q112 154 197 144" fill="none" stroke="#ffd382" stroke-width="3.2" stroke-linecap="round"/>
      <text x="38" y="188" fill="#ffe2a6" font-size="31" font-weight="700" letter-spacing="3">元气开场</text>
      <text x="39" y="223" fill="#fff1dc" font-size="13.5" opacity=".9">外焦里嫩，一口咬开</text>
      <text x="39" y="243" fill="#fff1dc" font-size="13.5" opacity=".9">是满满的工作日元气。</text>
      <g font-size="11.5" font-weight="600">
        <rect x="38" y="270" width="68" height="27" rx="13.5" fill="#ffd58a" opacity=".95"/>
        <text x="72" y="287.5" text-anchor="middle" fill="#712913">高蛋白</text>
        <rect x="114" y="270" width="68" height="27" rx="13.5" fill="#4d180e" opacity=".45" stroke="#ffe1b5" stroke-opacity=".36"/>
        <text x="148" y="287.5" text-anchor="middle" fill="#ffebd1">少油煎</text>
      </g>
      <text x="41" y="329" fill="#ffd9ac" font-size="10" letter-spacing="2.4" opacity=".8">PAN-SEARED CHICKEN · 15 MIN</text>
    </g>
    <!-- the plate -->
    <ellipse cx="463" cy="202" rx="147" ry="143" fill="#53170b" opacity=".44" filter="url(#${u}-shadow)"/>
    <circle cx="456" cy="188" r="148" fill="url(#${u}-plate)" stroke="#fff7e5" stroke-opacity=".55" stroke-width="1.6"/>
    <circle cx="456" cy="188" r="136" fill="none" stroke="#d8ad73" stroke-opacity=".55" stroke-width="1.2"/>
    <circle cx="456" cy="188" r="122" fill="url(#${u}-well)" stroke="#e2bb86" stroke-opacity=".7" stroke-width="1"/>
    <g clip-path="url(#${u}-plateclip)">
      ${leaf(350, 269, -154, .95, 'url(#' + u + '-leaf)')}
      ${leaf(366, 284, -70, .8, '#3c8343')}
      ${leaf(432, 300, -17, .86, '#72b356')}
      ${leaf(505, 294, 22, .74, 'url(#' + u + '-leaf)')}
      ${leaf(342, 196, -196, .72, '#3d8041')}
      ${leaf(564, 209, 43, .62, '#4d9948')}
      <!-- grill drizzle beneath -->
      <path d="M372 240 C404 227 428 257 460 238 C490 220 522 249 555 222" fill="none" stroke="url(#${u}-drizzle)" stroke-width="5.2" stroke-linecap="round" opacity=".58"/>
      ${slices.join('')}
      <!-- herbs & finishing salt -->
      <g fill="#3f7b36">
        <ellipse cx="476" cy="146" rx="5" ry="2.4" transform="rotate(-25 476 146)"/><ellipse cx="490" cy="152" rx="4" ry="2" transform="rotate(22 490 152)"/>
        <ellipse cx="424" cy="188" rx="4" ry="2.1" transform="rotate(-18 424 188)"/><ellipse cx="460" cy="208" rx="4.2" ry="2" transform="rotate(34 460 208)"/>
      </g>
      <g fill="#fff7dc" opacity=".85"><circle cx="468" cy="180" r="1.4"/><circle cx="440" cy="201" r="1.2"/><circle cx="489" cy="143" r="1.1"/><circle cx="452" cy="217" r="1"/></g>
      <!-- cherry tomatoes -->
      <g transform="translate(526 281)">
        <ellipse cx="2" cy="5" rx="19" ry="17" fill="#671b14" opacity=".25"/>
        <circle r="18" fill="url(#${u}-tomato)"/>
        <ellipse cx="-6" cy="-8" rx="5" ry="2.6" fill="#ffe4cd" opacity=".58" transform="rotate(-28 -6 -8)"/>
        <path d="M0 -3 l-7 -5 M0 -3 l8 -5 M0 -3 l-3 7 M0 -3 l6 6" stroke="#356c32" stroke-width="2.4" stroke-linecap="round"/>
        <circle r="2.3" fill="#4c8538"/>
      </g>
      <g transform="translate(498 298) scale(.76)">
        <circle r="18" fill="url(#${u}-tomato)"/><ellipse cx="-6" cy="-8" rx="5" ry="2.6" fill="#ffe4cd" opacity=".5" transform="rotate(-28 -6 -8)"/>
      </g>
      <!-- lemon slice -->
      <g transform="translate(377 270) rotate(-16)">
        <circle r="23" fill="#8c4a17" opacity=".23" transform="translate(2 4)"/>
        <circle r="23" fill="url(#${u}-lemon)" stroke="#fff3a7" stroke-width="2.3"/>
        <circle r="17" fill="#ffe566" opacity=".8"/>
        <g stroke="#fff6bd" stroke-width="1.5" opacity=".95"><path d="M0 0V-17 M0 0L14.7 -8.5 M0 0L14.7 8.5 M0 0V17 M0 0L-14.7 8.5 M0 0L-14.7 -8.5"/></g>
        <circle r="2.6" fill="#fff8ce"/>
      </g>
      <!-- hot steam -->
      <g fill="none" stroke="#fff9ed" stroke-linecap="round" class="ambient">
        <path class="steam steam-1" d="M431 147 C413 128 446 113 432 92 C421 75 438 64 438 47" stroke-width="4" opacity=".23"/>
        <path class="steam steam-2" d="M484 136 C468 115 501 101 487 78 C478 61 493 52 489 36" stroke-width="3.4" opacity=".2"/>
        <path class="steam steam-3" d="M522 142 C510 125 532 111 522 94 C516 82 524 74 523 62" stroke-width="2.5" opacity=".16"/>
      </g>
    </g>
    <circle cx="604" cy="35" r="2" fill="#ffe8bd" opacity=".5"/><circle cx="618" cy="52" r="1.2" fill="#ffe8bd" opacity=".4"/>
  </svg>`;
}

function artLightB(uid = 'x') {
  const u = `lb-${uid}`;
  const slicePath = 'M-78 -63 C-47 -95 39 -98 76 -63 C106 -36 110 22 85 58 C54 98 -29 100 -68 73 C-105 46 -112 -19 -78 -63Z';
  const fiber = [];
  for (let i = -4; i <= 4; i++) {
    const off = i * 13;
    fiber.push(`<path d="M${off - 18} ${-60 + Math.abs(i) * 4} C${off - 36} -22 ${off + 28} 12 ${off + 8} ${62 - Math.abs(i) * 3}" fill="none" stroke="${i % 2 ? '#dcae6d' : '#fff5d8'}" stroke-width="${i % 2 ? 2 : 1.5}" opacity="${i % 2 ? .48 : .62}" stroke-linecap="round"/>`);
  }
  const medallion = (x, y, rot, sc, idx, hero = false) => `
    <g transform="translate(${x} ${y}) rotate(${rot}) scale(${sc})">
      <path d="${slicePath}" fill="#7f3d16" opacity=".44" transform="translate(2 7)" filter="url(#${u}-soft)"/>
      <path d="${slicePath}" fill="url(#${u}-crust)" stroke="#8b451c" stroke-width="3"/>
      <g clip-path="url(#${u}-crustclip)">
        <path d="M-82 -51 C-36 -70 35 -71 78 -43" fill="none" stroke="#ffe0a1" stroke-width="3" opacity=".4" stroke-linecap="round"/>
        <path d="M-97 -22 C-100 8 -83 42 -61 62" fill="none" stroke="#78330f" stroke-width="5" opacity=".28" stroke-linecap="round"/>
        <path d="M-50 -86 L-24 -74 M-3 -92 L18 -78 M45 -86 L62 -69 M80 -63 L94 -48" stroke="#6e2e0e" stroke-width="4.5" opacity=".55" stroke-linecap="round"/>
        <g fill="#ffe7b4" opacity=".55"><circle cx="-63" cy="-85" r="1.3"/><circle cx="53" cy="-89" r="1.1"/><circle cx="-101" cy="15" r="1.2"/><circle cx="94" cy="8" r="1"/></g>
      </g>
      <g transform="scale(.80)">
        <path d="${slicePath}" fill="url(#${u}-meat)" stroke="#e3b671" stroke-width="2.3"/>
        <g clip-path="url(#${u}-meatclip)">
          ${fiber.join('')}
          <ellipse cx="-20" cy="-42" rx="58" ry="20" fill="#fff6d9" opacity=".24" transform="rotate(-9 -20 -42)"/>
          <ellipse cx="18" cy="34" rx="35" ry="12" fill="#c9914d" opacity=".16" transform="rotate(14 18 34)"/>
          <!-- herb butter melting on the hero slice -->
          ${hero ? `<g transform="translate(-22 -31) rotate(-8)"><ellipse rx="22" ry="12" fill="#ffe598" opacity=".94"/><ellipse cx="-5" cy="-3" rx="12" ry="5" fill="#fff4c0" opacity=".8"/><ellipse cx="4" cy="3" rx="15" ry="4" fill="#f1c65e" opacity=".8"/><circle cx="-8" cy="-1" r="2" fill="#4e923f"/><circle cx="5" cy="-4" r="1.5" fill="#4e923f"/><circle cx="11" cy="5" r="1.7" fill="#4e923f"/></g>` : ''}
          <!-- glistening juice beads -->
          <g fill="#fff9e3" opacity=".74">
            <ellipse cx="-34" cy="14" rx="8" ry="2.4" transform="rotate(22 -34 14)"/><ellipse cx="22" cy="24" rx="11" ry="2.8" transform="rotate(13 22 24)"/>
            <ellipse cx="-4" cy="42" rx="6" ry="1.8" transform="rotate(-10 -4 42)"/><ellipse cx="39" cy="-16" rx="6" ry="1.8" transform="rotate(-15 39 -16)"/>
          </g>
          <g fill="#5a9c45" opacity=".9"><ellipse cx="30" cy="11" rx="3.3" ry="1.7" transform="rotate(22 30 11)"/><ellipse cx="-40" cy="-26" rx="2.7" ry="1.4" transform="rotate(-18 -40 -26)"/><ellipse cx="44" cy="31" rx="2.4" ry="1.3" transform="rotate(8 44 31)"/></g>
          <g fill="#34261a" opacity=".5"><circle cx="-54" cy="18" r="1.1"/><circle cx="8" cy="-14" r="1"/><circle cx="52" cy="-2" r="1.2"/><circle cx="-12" cy="29" r=".9"/></g>
        </g>
      </g>
    </g>`;
  const rosemary = `<g transform="translate(520 290) rotate(-12)" stroke-linecap="round">
      <path d="M0 34 Q42 2 112 -26" fill="none" stroke="#52653a" stroke-width="3"/>
      ${Array.from({length: 12}, (_, i) => { const x = 10 + i * 8.4; const y = 28 - i * 4.45; return `<path d="M${x} ${y} q-5 -15 -15 -22 M${x + 2} ${y - 1} q8 -12 18 -15" fill="none" stroke="${i % 2 ? '#6c8b52' : '#496840'}" stroke-width="2.6"/>`; }).join('')}
    </g>`;
  return `
  <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" role="img" aria-label="切开鸡胸近景样例画面">
    <defs>
      <linearGradient id="${u}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#170b0d"/><stop offset=".46" stop-color="#41201a"/><stop offset="1" stop-color="#8a4423"/></linearGradient>
      <radialGradient id="${u}-warm" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffb55d" stop-opacity=".52"/><stop offset="1" stop-color="#ff9c48" stop-opacity="0"/></radialGradient>
      <linearGradient id="${u}-board" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6e4329"/><stop offset=".46" stop-color="#482717"/><stop offset="1" stop-color="#28130f"/></linearGradient>
      <linearGradient id="${u}-crust" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#ffd481"/><stop offset=".42" stop-color="#e3993f"/><stop offset="1" stop-color="#9a4a1e"/></linearGradient>
      <radialGradient id="${u}-meat" cx=".46" cy=".4" r=".68"><stop offset="0" stop-color="#fff6d8"/><stop offset=".46" stop-color="#f9e3b2"/><stop offset="1" stop-color="#e5b873"/></radialGradient>
      <radialGradient id="${u}-juice" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#ffd77d"/><stop offset=".5" stop-color="#e59336"/><stop offset="1" stop-color="#a9551d"/></radialGradient>
      <filter id="${u}-soft" x="-35%" y="-35%" width="180%" height="190%"><feGaussianBlur stdDeviation="8"/></filter>
      <filter id="${u}-drop" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="9" stdDeviation="9" flood-color="#120605" flood-opacity=".6"/></filter>
      <clipPath id="${u}-crustclip"><path d="${slicePath}"/></clipPath>
      <clipPath id="${u}-meatclip"><path d="${slicePath}"/></clipPath>
      <linearGradient id="${u}-shade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#160a0c" stop-opacity=".82"/><stop offset=".47" stop-color="#221011" stop-opacity=".3"/><stop offset=".7" stop-color="#2c1412" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#${u}-bg)"/>
    <circle cx="480" cy="154" r="236" fill="url(#${u}-warm)"/>
    <path d="M340 0 L640 0 L640 128 Q500 64 340 0Z" fill="#ffc673" opacity=".07"/>
    <circle cx="548" cy="68" r="105" fill="none" stroke="#ffd28a" stroke-width="1" opacity=".12"/>
    <circle cx="548" cy="68" r="130" fill="none" stroke="#ffd28a" stroke-width="1" opacity=".08"/>
    <!-- cutting board, slightly rotated macro perspective -->
    <g transform="rotate(-7 480 206)" filter="url(#${u}-drop)">
      <rect x="302" y="104" width="394" height="222" rx="34" fill="url(#${u}-board)" stroke="#b47c4c" stroke-opacity=".32" stroke-width="1.6"/>
      <rect x="315" y="117" width="368" height="196" rx="25" fill="none" stroke="#2a140e" stroke-opacity=".5" stroke-width="2"/>
      <g fill="none" stroke="#d39a64" stroke-width="1" opacity=".12">
        <path d="M330 160 Q450 132 640 156"/><path d="M330 200 Q482 177 668 208"/><path d="M328 248 Q474 224 668 256"/><path d="M354 288 Q480 270 650 292"/>
        <path d="M416 124 Q422 182 408 246 Q404 276 414 306"/><path d="M574 122 Q562 186 580 252 Q584 278 574 308"/>
      </g>
    </g>
    <!-- rosemary behind -->
    ${rosemary}
    <!-- juice pool on the board -->
    <ellipse cx="451" cy="290" rx="116" ry="24" fill="#8b3914" opacity=".35" filter="url(#${u}-soft)"/>
    <path d="M356 279 C398 263 457 282 504 270 C552 259 590 275 606 286 C579 309 523 315 469 311 C421 308 375 301 356 279Z" fill="url(#${u}-juice)" opacity=".65"/>
    <path d="M391 285 Q461 294 531 279" fill="none" stroke="#ffe3a0" stroke-width="2.6" opacity=".45" stroke-linecap="round"/>
    <g fill="url(#${u}-juice)" stroke="#ffd88d" stroke-opacity=".28" stroke-width="1">
      <ellipse cx="607" cy="312" rx="6" ry="3.2"/><ellipse cx="344" cy="300" rx="4.2" ry="2.4"/><ellipse cx="570" cy="329" rx="2.8" ry="1.8"/>
    </g>
    <!-- thick fanned medallions -->
    ${medallion(527, 145, 11, .77, 0)}
    ${medallion(488, 174, -3, .9, 1)}
    ${medallion(447, 203, -15, 1.03, 2)}
    ${medallion(405, 228, -25, 1.15, 3, true)}
    <!-- herbs in the foreground -->
    <g fill="#4e823d"><ellipse cx="333" cy="270" rx="5" ry="2.6" transform="rotate(-24 333 270)"/><ellipse cx="593" cy="253" rx="4.6" ry="2.2" transform="rotate(18 593 253)"/><ellipse cx="578" cy="259" rx="3.2" ry="1.7" transform="rotate(-32 578 259)"/></g>
    <g fill="#fff4d6" opacity=".8"><circle cx="382" cy="276" r="1.4"/><circle cx="562" cy="271" r="1.2"/><circle cx="613" cy="261" r="1.1"/><circle cx="496" cy="302" r="1"/></g>
    <!-- rising steam -->
    <g fill="none" stroke="#fff4e2" stroke-linecap="round" class="ambient">
      <path class="steam steam-1" d="M460 126 C437 97 482 82 463 55 C450 37 472 27 470 13" stroke-width="4.2" opacity=".2"/>
      <path class="steam steam-2" d="M512 113 C494 89 527 72 515 48 C506 32 522 24 520 8" stroke-width="3" opacity=".16"/>
      <path class="steam steam-3" d="M431 148 C411 124 444 103 430 85 C423 76 430 67 432 58" stroke-width="2.4" opacity=".13"/>
    </g>
    <!-- editorial copy over dark warm gradient -->
    <rect width="320" height="360" fill="url(#${u}-shade)"/>
    <g font-family="'Microsoft YaHei UI','PingFang SC','Noto Sans SC',sans-serif">
      <rect x="36" y="32" width="147" height="27" rx="13.5" fill="#2b1312" opacity=".72" stroke="#ffc880" stroke-opacity=".32"/>
      <circle cx="50" cy="45.5" r="3" fill="#ffb05c"/>
      <text x="60" y="50" fill="#ffe0b5" font-size="11.5" font-weight="600" letter-spacing="1.5">口感钩子 · VOL.02</text>
      <text x="34" y="125" fill="#fff3dd" font-size="56" font-weight="800" letter-spacing="1.8">鸡胸不柴</text>
      <path d="M37 145 Q103 151 192 142" fill="none" stroke="#f3ac56" stroke-width="3.2" stroke-linecap="round"/>
      <text x="36" y="187" fill="#ffd28c" font-size="30" font-weight="700" letter-spacing="1.6">切开，看这口鲜嫩</text>
      <text x="38" y="223" fill="#f7e2c7" font-size="13.5" opacity=".88">刀锋落下，汁水还锁在纹理里。</text>
      <text x="38" y="243" fill="#f7e2c7" font-size="13.5" opacity=".88">少油慢煎，鸡胸也能嫩得有回响。</text>
      <g font-size="11.5" font-weight="600">
        <rect x="36" y="270" width="86" height="27" rx="13.5" fill="#ffbd6d" opacity=".96"/>
        <text x="79" y="287.5" text-anchor="middle" fill="#3b170d">汁水锁鲜</text>
        <rect x="130" y="270" width="70" height="27" rx="13.5" fill="#2b1312" opacity=".64" stroke="#ffc880" stroke-opacity=".32"/>
        <text x="165" y="287.5" text-anchor="middle" fill="#ffe7ca">近景特写</text>
      </g>
      <text x="39" y="330" fill="#ffd0a0" font-size="10" letter-spacing="2.4" opacity=".68">THE JUICY CUT · MACRO 100MM</text>
    </g>
  </svg>`;
}

function artLightC(uid = 'x') {
  const u = `lc-${uid}`;
  const leaves = [], grains = [], seeds = [];
  const leafSpecs = [[0,0,-25,.95,'#3e843f'],[10,-4,25,1,'#5ba443'],[-6,12,-80,.9,'#6fb84f'],[14,15,40,.94,'#2f733d'],[0,30,-15,.88,'#7cc45b'],[12,32,65,.86,'#4b9647'],[-4,40,-50,.86,'#8ad067'],[18,48,25,.92,'#3a8342'],[-18,50,-115,.8,'#5ca94c'],[22,20,110,.82,'#68b151']];
  leafSpecs.forEach(([x,y,r,s,c]) => leaves.push(`<g transform="translate(540 ${150 + y}) rotate(${r}) scale(${s})"><path d="M0 0 C12 -21 33 -25 48 -4 C37 19 14 24 0 0Z" fill="${c}"/><path d="M4 -1 Q25 -4 43 -4" fill="none" stroke="#d4f0a4" stroke-width="1.2" opacity=".48"/></g>`));
  // deterministic grain + vegetable mosaic
  let s = 17;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const grainPal = ['#f2cc80', '#e9b469', '#ffe2a0', '#c58e49', '#f7d994', '#d7a25a', '#a76e39'];
  for (let i = 0; i < 95; i++) {
    const x = 357 + rnd() * 112, y = 197 + rnd() * 82;
    grains.push(`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(1.8 + rnd() * 2.8).toFixed(1)}" ry="${(1.3 + rnd() * 1.7).toFixed(1)}" fill="${grainPal[Math.floor(rnd() * grainPal.length)]}" transform="rotate(${Math.floor(rnd() * 180)} ${x.toFixed(1)} ${y.toFixed(1)})" opacity=".94"/>`);
  }
  const corn = [[373,222],[390,229],[405,217],[424,233],[441,224],[452,243],[384,250],[406,257],[434,253],[367,239],[447,211],[420,246]];
  corn.forEach(([x,y],i) => grains.push(`<g transform="translate(${x} ${y}) rotate(${(i * 37) % 120 - 30})"><ellipse rx="6.4" ry="4.5" fill="#ffd257"/><ellipse cx="-1.6" cy="-1.5" rx="3.4" ry="1.5" fill="#fff1a1" opacity=".78"/></g>`));
  const beans = [[378,237],[399,231],[417,226],[438,239],[458,232],[393,266],[414,268],[431,260],[449,255],[371,257]];
  beans.forEach(([x,y],i) => grains.push(`<g transform="translate(${x} ${y}) rotate(${i * 29})"><ellipse rx="8.4" ry="5.2" fill="#69b754"/><ellipse cx="-1" cy="-1.8" rx="4.8" ry="2.2" fill="#a6e080" opacity=".62"/></g>`));
  // fresh salad details on right well
  leaves.push(`<g transform="translate(405 184) rotate(-15)"><circle r="11" fill="#ff7a62"/><circle r="8.2" fill="#ffb096" opacity=".8"/><circle cx="1" cy="1" r="4.4" fill="#ffd9a0" opacity=".9"/></g>`);
  return `
  <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" role="img" aria-label="工作日午餐三宫格便当样例画面">
    <defs>
      <linearGradient id="${u}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#082723"/><stop offset=".48" stop-color="#145040"/><stop offset="1" stop-color="#2f7e66"/></linearGradient>
      <radialGradient id="${u}-light" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#d5ffb8" stop-opacity=".22"/><stop offset="1" stop-color="#8ee0b0" stop-opacity="0"/></radialGradient>
      <linearGradient id="${u}-tray" x1="0" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#fff8e8"/><stop offset=".5" stop-color="#ecdcc0"/><stop offset="1" stop-color="#bfa786"/></linearGradient>
      <linearGradient id="${u}-well" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0e2925"/><stop offset="1" stop-color="#203a32"/></linearGradient>
      <linearGradient id="${u}-chick" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#ffd988"/><stop offset=".5" stop-color="#e8a148"/><stop offset="1" stop-color="#b4642b"/></linearGradient>
      <radialGradient id="${u}-egg" cx=".4" cy=".32" r=".72"><stop offset="0" stop-color="#fff9e6"/><stop offset=".82" stop-color="#f3e2bd"/><stop offset="1" stop-color="#d9c298"/></radialGradient>
      <radialGradient id="${u}-yolk" cx=".36" cy=".32" r=".74"><stop offset="0" stop-color="#ffe27a"/><stop offset=".56" stop-color="#ffc33d"/><stop offset="1" stop-color="#eb9228"/></radialGradient>
      <radialGradient id="${u}-tom" cx=".35" cy=".3" r=".76"><stop offset="0" stop-color="#ff997d"/><stop offset=".55" stop-color="#f2563f"/><stop offset="1" stop-color="#bc2e27"/></radialGradient>
      <radialGradient id="${u}-cuc" cx=".4" cy=".4" r=".7"><stop offset="0" stop-color="#e8f8b4"/><stop offset=".68" stop-color="#b9e58b"/><stop offset="1" stop-color="#62a95c"/></radialGradient>
      <filter id="${u}-trayShadow" x="-30%" y="-30%" width="170%" height="180%"><feDropShadow dx="0" dy="14" stdDeviation="12" flood-color="#021410" flood-opacity=".55"/></filter>
      <filter id="${u}-inset" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.4"/></filter>
      <clipPath id="${u}-grainclip"><rect x="351" y="185" width="119" height="98" rx="21"/></clipPath>
      <clipPath id="${u}-saladclip"><rect x="489" y="76" width="116" height="208" rx="22"/></clipPath>
      <clipPath id="${u}-chickclip"><rect x="349" y="77" width="121" height="97" rx="21"/></clipPath>
    </defs>
    <rect width="640" height="360" fill="url(#${u}-bg)"/>
    <circle cx="380" cy="80" r="250" fill="url(#${u}-light)"/>
    <!-- large botanical shadows -->
    <g fill="#041b18" opacity=".36">
      <path d="M0 0 H165 Q90 58 0 68Z"/><path d="M640 0 H545 Q565 52 640 96Z"/><path d="M0 360 V278 Q74 284 106 360Z"/>
      <path d="M640 360 H565 Q590 312 640 294Z"/>
    </g>
    <g opacity=".16" fill="none" stroke="#baf1b1" stroke-width="1.2">
      <path d="M32 306 H150 M32 322 H112"/><circle cx="155" cy="310" r="2.5" fill="#ffcc78" stroke="none"/>
    </g>
    <!-- copy -->
    <g font-family="'Microsoft YaHei UI','PingFang SC','Noto Sans SC',sans-serif">
      <rect x="37" y="32" width="157" height="27" rx="13.5" fill="#06211d" opacity=".55" stroke="#b7f0c2" stroke-opacity=".24"/>
      <circle cx="51" cy="45.5" r="3" fill="#ffd77e"/>
      <text x="61" y="50" fill="#d6f6d0" font-size="11.5" font-weight="600" letter-spacing="1.4">工作日午餐 · VOL.03</text>
      <text x="35" y="126" fill="#fff9e9" font-size="48" font-weight="800" letter-spacing="1.2">工作日午餐</text>
      <path d="M38 146 Q122 153 236 143" fill="none" stroke="#b6ed9e" stroke-width="3.2" stroke-linecap="round"/>
      <text x="37" y="187" fill="#c9f4b0" font-size="30" font-weight="700" letter-spacing="1.2">三宫格，一份满足</text>
      <text x="39" y="222" fill="#e9f6e4" font-size="13.5" opacity=".88">优质蛋白、清爽蔬菜、慢碳主食，</text>
      <text x="39" y="242" fill="#e9f6e4" font-size="13.5" opacity=".88">认真吃饭，也可以很省心。</text>
      <g font-size="11.5" font-weight="600">
        <rect x="38" y="269" width="74" height="27" rx="13.5" fill="#ffd37d"/>
        <text x="75" y="286.5" text-anchor="middle" fill="#154332">优质蛋白</text>
        <rect x="120" y="269" width="74" height="27" rx="13.5" fill="#e9f8d8"/>
        <text x="157" y="286.5" text-anchor="middle" fill="#1b553d">新鲜蔬果</text>
        <rect x="202" y="269" width="62" height="27" rx="13.5" fill="#06211d" opacity=".48" stroke="#b7f0c2" stroke-opacity=".24"/>
        <text x="233" y="286.5" text-anchor="middle" fill="#d6f6d0">慢碳</text>
      </g>
      <text x="39" y="329" fill="#c4efd2" font-size="10" letter-spacing="2.1" opacity=".72">THE WORKDAY BENTO · THREE COMPARTMENTS</text>
    </g>
    <!-- cream bento tray -->
    <g transform="rotate(2 478 181)" filter="url(#${u}-trayShadow)">
      <rect x="336" y="57" width="286" height="249" rx="35" fill="url(#${u}-tray)" stroke="#fffaf0" stroke-opacity=".6" stroke-width="1.5"/>
      <rect x="343" y="64" width="272" height="235" rx="29" fill="none" stroke="#9f8766" stroke-opacity=".54" stroke-width="1.2"/>
      <!-- chicken compartment -->
      <rect x="349" y="77" width="121" height="97" rx="21" fill="url(#${u}-well)"/>
      <g clip-path="url(#${u}-chickclip)">
        <rect x="342" y="72" width="135" height="108" fill="#142e29"/>
        <g transform="translate(410 131)">
          ${[[-33,11,-27,.74],[-18,0,-17,.82],[-2,-12,-8,.86],[15,-20,2,.8],[31,-28,9,.68]].map(([x,y,r,sc],i)=>`<g transform="translate(${x} ${y}) rotate(${r}) scale(${sc})"><rect x="-41" y="-19" width="82" height="38" rx="15" fill="url(#${u}-chick)" stroke="#9d4f21" stroke-width="1.6"/><g opacity=".7" stroke="#7c3713" stroke-width="4.2" stroke-linecap="round" fill="none"><path d="M-26 -14 L-16 14"/><path d="M-3 -15 L7 14"/><path d="M20 -15 L29 13"/></g><path d="M-29 -12 Q-6 -16 22 -12" fill="none" stroke="#ffe4a4" stroke-width="1.7" opacity=".66" stroke-linecap="round"/><g fill="#fff0bf"><circle cx="${-15 + i * 5}" cy="-5" r="1.2"/><circle cx="${8 + i * 2}" cy="1" r="1"/></g></g>`).join('')}
        </g>
        <g fill="#fff3cf" opacity=".8"><ellipse cx="382" cy="107" rx="3.1" ry="1.5" transform="rotate(24 382 107)"/><ellipse cx="419" cy="114" rx="2.8" ry="1.5" transform="rotate(-22 419 114)"/><ellipse cx="439" cy="102" rx="2.4" ry="1.3" transform="rotate(12 439 102)"/><ellipse cx="399" cy="147" rx="2.6" ry="1.4"/></g>
        <g fill="#3b7e38" opacity=".9"><ellipse cx="434" cy="139" rx="3.2" ry="1.8" transform="rotate(-32 434 139)"/><ellipse cx="372" cy="126" rx="2.6" ry="1.4" transform="rotate(22 372 126)"/></g>
      </g>
      <rect x="349" y="77" width="121" height="97" rx="21" fill="none" stroke="#071b17" stroke-width="3" opacity=".42"/>
      <!-- grain compartment -->
      <rect x="351" y="185" width="119" height="98" rx="21" fill="url(#${u}-well)"/>
      <g clip-path="url(#${u}-grainclip)">
        <rect x="348" y="181" width="125" height="106" fill="#7c4e2d"/>
        <ellipse cx="418" cy="249" rx="78" ry="54" fill="#bd8347"/>
        ${grains.join('')}
        <path d="M357 255 Q385 280 416 281 Q442 282 463 265" fill="none" stroke="#ffe3a2" stroke-width="1.3" opacity=".22"/>
      </g>
      <rect x="351" y="185" width="119" height="98" rx="21" fill="none" stroke="#071b17" stroke-width="3" opacity=".42"/>
      <!-- salad compartment -->
      <rect x="489" y="76" width="116" height="208" rx="22" fill="url(#${u}-well)"/>
      <g clip-path="url(#${u}-saladclip)">
        <rect x="484" y="70" width="126" height="220" fill="#153c32"/>
        <!-- layered ruffled lettuce -->
        ${[[0,232,-20,.98,'#2e7d45'],[8,208,40,1.06,'#4fa64d'],[0,186,-55,.96,'#77c25a'],[10,163,25,1.02,'#3d9148'],[-2,145,-40,.96,'#6bbb57'],[7,124,50,.98,'#40964d'],[0,103,-25,.9,'#63b657']].map(([dx,y,r,sc,c],i)=>`<g transform="translate(${540 + dx} ${y}) rotate(${r}) scale(${sc})"><path d="M-51 0 C-43 -15 -29 -24 -18 -23 C-13 -37 3 -42 16 -35 C28 -45 48 -34 50 -16 C64 -9 66 10 53 19 C54 34 36 43 18 37 C5 48 -18 42 -25 29 C-43 32 -55 20 -51 0Z" fill="${c}"/><path d="M-51 0 C-34 -4 -21 1 -8 8 C7 15 29 16 53 19" fill="none" stroke="#d0f1a3" stroke-width="1.5" opacity=".3"/></g>`).join('')}
        <!-- purple cabbage ribbons -->
        <g fill="none" stroke-linecap="round"><path d="M507 255 Q531 229 559 239 Q578 246 596 225" stroke="#b678b4" stroke-width="6" opacity=".9"/><path d="M514 264 Q539 242 570 250" stroke="#e0a8d8" stroke-width="3" opacity=".72"/><path d="M574 274 Q584 247 601 237" stroke="#8d4f97" stroke-width="5" opacity=".75"/></g>
        <!-- cucumber slices -->
        <g transform="translate(573 243) rotate(-16)"><circle r="22" fill="#3e8852"/><circle r="19" fill="url(#${u}-cuc)" stroke="#e2f8b8" stroke-width="1.4"/><circle r="8" fill="#e6f7b3" opacity=".9"/><g fill="#85bb63"><ellipse cx="0" cy="-7" rx="1.6" ry="3.3"/><ellipse cx="6" cy="-3" rx="3.2" ry="1.6"/><ellipse cx="6" cy="4" rx="3.2" ry="1.6" transform="rotate(30 6 4)"/><ellipse cx="0" cy="7" rx="1.6" ry="3.3"/><ellipse cx="-6" cy="4" rx="3.2" ry="1.6" transform="rotate(-30 -6 4)"/><ellipse cx="-6" cy="-3" rx="3.2" ry="1.6"/></g></g>
        <g transform="translate(530 267) rotate(14) scale(.82)"><circle r="22" fill="#34794a"/><circle r="19" fill="url(#${u}-cuc)" stroke="#e2f8b8" stroke-width="1.4"/><circle r="8" fill="#e6f7b3" opacity=".9"/><g fill="#85bb63"><ellipse cx="0" cy="-7" rx="1.6" ry="3.3"/><ellipse cx="6" cy="-3" rx="3.2" ry="1.6"/><ellipse cx="6" cy="4" rx="3.2" ry="1.6" transform="rotate(30 6 4)"/><ellipse cx="0" cy="7" rx="1.6" ry="3.3"/><ellipse cx="-6" cy="4" rx="3.2" ry="1.6" transform="rotate(-30 -6 4)"/><ellipse cx="-6" cy="-3" rx="3.2" ry="1.6"/></g></g>
        <!-- jammy egg half -->
        <g transform="translate(546 178) rotate(-8)">
          <ellipse cx="1" cy="4" rx="37" ry="39" fill="#09261e" opacity=".32"/>
          <path d="M-39 -2 C-39 -24 -22 -40 0 -40 C24 -40 40 -23 40 -1 C40 21 24 39 -2 39 C-24 39 -39 22 -39 -2Z" fill="url(#${u}-egg)" stroke="#fff9e9" stroke-width="1.6"/>
          <ellipse cy="3" rx="24" ry="25" fill="url(#${u}-yolk)"/>
          <ellipse cx="-7" cy="-7" rx="8" ry="4.5" fill="#fff4b7" opacity=".65" transform="rotate(-25 -7 -7)"/>
          <g fill="#fff6c9"><circle cx="-11" cy="2" r="1.3"/><circle cx="8" cy="-7" r="1.1"/><circle cx="12" cy="9" r="1.4"/><circle cx="-3" cy="15" r="1"/></g>
        </g>
        <!-- tomatoes -->
        <g transform="translate(518 208)"><circle r="17" fill="url(#${u}-tom)"/><ellipse cx="-5" cy="-7" rx="4.6" ry="2.4" fill="#ffe0cf" opacity=".6" transform="rotate(-25 -5 -7)"/><path d="M0 -2 l-5 -4 M0 -2 l6 -4 M0 -2 l-1 5" stroke="#387c3e" stroke-width="2" stroke-linecap="round"/></g>
        <g transform="translate(570 199) scale(.82)"><circle r="17" fill="url(#${u}-tom)"/><ellipse cx="-5" cy="-7" rx="4.6" ry="2.4" fill="#ffe0cf" opacity=".55" transform="rotate(-25 -5 -7)"/></g>
        <g transform="translate(592 222) scale(.7)"><circle r="17" fill="url(#${u}-tom)"/><ellipse cx="-5" cy="-7" rx="4.6" ry="2.4" fill="#ffe0cf" opacity=".5"/></g>
        <!-- herbs -->
        <g fill="#d6f59a" opacity=".8"><ellipse cx="511" cy="107" rx="3.4" ry="1.7" transform="rotate(-25 511 107)"/><ellipse cx="580" cy="121" rx="2.7" ry="1.5" transform="rotate(22 580 121)"/><ellipse cx="560" cy="221" rx="2.5" ry="1.4" transform="rotate(-20 560 221)"/></g>
      </g>
      <rect x="489" y="76" width="116" height="208" rx="22" fill="none" stroke="#071b17" stroke-width="3" opacity=".42"/>
      <rect x="496" y="83" width="102" height="194" rx="17" fill="none" stroke="#fff3d6" stroke-opacity=".14" stroke-width="1"/>
      <!-- little tray stamp -->
      <g transform="translate(441 291) rotate(0)"><circle r="9" fill="#215b49" opacity=".76"/><path d="M-4 0 Q0 -5 4 0 Q0 5 -4 0Z" fill="#fff0cc"/></g>
      <circle cx="580" cy="69" r="2.6" fill="#aa8a64" opacity=".55"/><circle cx="350" cy="72" r="2.6" fill="#aa8a64" opacity=".55"/>
    </g>
    <!-- drifting herbs / steam -->
    <g class="ambient" fill="none" stroke="#f4ffe8" stroke-linecap="round">
      <path class="steam steam-2" d="M402 105 C388 86 410 73 400 55" stroke-width="2.6" opacity=".24"/>
      <path class="steam steam-1" d="M433 99 C420 82 443 67 432 48" stroke-width="3" opacity=".2"/>
    </g>
    <g opacity=".55" fill="#ccf7b3"><ellipse cx="325" cy="39" rx="4" ry="1.7" transform="rotate(-32 325 39)"/><ellipse cx="619" cy="318" rx="3.3" ry="1.5" transform="rotate(22 619 318)"/></g>
  </svg>`;
}

(function(){
'use strict';
/* ── 01 · declared copy, presets, presentation catalog ──────────────── */
const DEMAND_TEXT = '帮「轻食新品」做一条 15 秒种草短视频，主打香煎鸡胸。核心卖点：每份 27g 高蛋白、5 分钟快煎、外焦里嫩不柴。画面要真实、有食欲，前 3 秒必须抓人。先出样片，质检确认合适就自动作为成片，同步分发到抖音、小红书、视频号、快手，各平台标题、正文和话题也一起生成。后面我想调整，随时在右边说，保留旧版本再出新版。';
const DEMAND_TAGS = ['15s 竖版', '真实食欲', '前 3 秒强钩子', '27g 高蛋白', '5 分钟快煎', '外焦里嫩不柴', '四平台分发'];
const DEMAND_EXCERPT = '帮「轻食新品」做一条 15 秒种草短视频，主打香煎鸡胸。核心卖点：每份 27g 高蛋白、5 分钟快煎、外焦里嫩不柴。画面要真实、有食欲，前 3 秒必须抓人…';
const TEAM_INTRO = '需求收到，我已经记进画布左上角的「需求简报」：15 秒竖版、真实有食欲、前 3 秒强钩子、27g 高蛋白 / 5 分钟快煎 / 不柴、四个平台同步分发。团队四位生产 Bot 这样分工：';
const DIVISION = [
  { key: 'strategy', name: '策略策划 Bot', ch: '策', tone: 'purple', desc: '锁定「高蛋白 · 5 分钟 · 不柴」三个卖点，定下先给食欲、再讲效率的沟通主线；' },
  { key: 'script', name: '脚本编导 Bot', ch: '编', tone: 'amber', desc: '15 秒口播分镜：先戳「又干又柴」的午餐痛点，再给切开特写，最后用利益点收口；' },
  { key: 'visual', name: '视觉设计 Bot', ch: '视', tone: 'pink', desc: '三联原创食帖：香煎金黄、切开爆汁、通勤餐桌三组真实食欲关键帧；' },
  { key: 'voice', name: '配音旁白 Bot', ch: '声', tone: 'teal', desc: '口语化、有食欲的年轻声线，中快节奏，把 27g 高蛋白说得轻松不硬广。' }
];
const PRODUCER_MESSAGES = {
  strategy: '卖点洞察已更新到画布：① 27g 高蛋白，午餐扛饿主力；② 5 分钟快煎，给忙碌的午餐省时间；③ 外焦里嫩不柴，一口爆汁的记忆点。沟通主线先用「切开还爆汁」的食欲画面破冰，再用效率与高蛋白收口。',
  script: '15 秒口播脚本完成：00–03s 反问开场「午餐还在吃又干又柴的鸡胸？」；03–10s 切开特写，外焦里嫩、汁水锁住；10–15s 利益点收束「27g 高蛋白、5 分钟快煎，明天午餐就吃它」。分镜已交给视觉与配音。',
  visual: '三联食帖关键帧已生成并更新到视觉节点：香煎金黄建立食欲，切开爆汁证明不柴，通勤餐桌带入打工人的午餐场景。主色走暖橙焦糖，白字粗体压住信息层级，直接用于样片合成。',
  voice: '口播节奏定稿：年轻、口语、中快语速，约 15 秒。开头半拍更提气，把重音落在「爆汁」和「不柴」，结尾行动句收得干脆。节奏轨道已交给样片生成引擎。',
  engine: '我已接住策略、脚本、视觉和配音的结果，正在把 15 秒分镜、三联画面与口播节奏合成为第一条样片 v1。新版本会追加在画布下方的版本流里，已有节点保持原位。'
};
const AUTO_REVIEW_SUB = {
  strategy: '已把卖点与人群重点写入策略节点；不重开流程，增量修订生效。',
  script: '已把这条补充写进脚本节点的口播与分镜；不重开流程，增量修订生效。',
  visual: '已把这条补充写进视觉节点的画面与色调；不重开流程，增量修订生效。',
  voice: '已把这条补充写进配音节点的节奏与语气；不重开流程，增量修订生效。'
};
const TARGET_LABELS = { strategy: '策略策划 Bot', script: '脚本编导 Bot', visual: '视觉设计 Bot', voice: '配音旁白 Bot', engine: '样片生成引擎' };
const ROLE_RULES = [
  { key: 'strategy', label: '卖点 / 人群', re: /健身|增肌|减脂|人群|受众|卖点|蛋白|扛饿|饱腹|上班族|打工人|学生|宝妈|定位|白领/g },
  { key: 'script', label: '脚本 / 口播', re: /开头|钩子|口语|口播|文案|台词|脚本|收口|行动号召|号召|结尾|金句|分镜|开场/g },
  { key: 'visual', label: '画面 / 食欲', re: /暖|食欲|画面|特写|色调|镜头|光线|构图|色泽|焦香|爆汁|汁水|颜色|滤镜/g },
  { key: 'voice', label: '配音 / 节奏', re: /节奏|语速|快慢|旁白|配音|声音|语气|停顿|音乐|鼓点|音效|快一些|快一点|再快/g }
];

const BOT_INFO = {
  user: { name: '你', ch: '你', tone: 'user', role: '创作者' },
  team: { name: '内容增长组', ch: '组', tone: 'team', role: '4 Bots 协作' },
  strategy: { name: '策略策划 Bot', ch: '策', tone: 'purple', role: '卖点与人群' },
  script: { name: '脚本编导 Bot', ch: '编', tone: 'amber', role: '口播与分镜' },
  visual: { name: '视觉设计 Bot', ch: '视', tone: 'pink', role: '画面与食欲' },
  voice: { name: '配音旁白 Bot', ch: '声', tone: 'teal', role: '节奏与声音' },
  engine: { name: '样片生成引擎', ch: '引', tone: 'blue', role: '合成工具节点' },
  qa: { name: '质检审片 Bot', ch: '盾', tone: 'qa', role: '质量与一致性' },
  auto: { name: 'MengBot 自动化', ch: 'M', tone: 'auto', role: '工作流自动化', autoRole: true }
};

/* four destination presets — copy reused from the approved v5 demo */
const PLATFORM_PRESETS = [
  { id: 'douyin', name: '抖音', ch: '抖', format: '9:16 竖版 · 15s · 强钩子', offset: 0,
    title: '别再吃又干又柴的鸡胸了！5分钟搞定高蛋白午餐',
    body: '外焦里嫩还爆汁，打工人减脂期也能吃得香。跟着做，明天午餐不用愁。',
    tags: ['#香煎鸡胸', '#高蛋白午餐', '#打工人便当', '#轻食食谱'] },
  { id: 'xiaohongshu', name: '小红书', ch: '红', format: '3:4 笔记封面 · 真诚种草', offset: 115,
    title: '减脂期也能吃得很香！5分钟香煎鸡胸便当🍱',
    body: '姐妹们，鸡胸真的不用水煮！小火慢煎锁住汁水，切开那一瞬间太治愈了～附懒人做法，通勤带饭刚刚好🤍',
    tags: ['#减脂餐', '#上班族带饭', '#鸡胸肉做法', '#轻食便当'] },
  { id: 'weixin', name: '视频号', ch: '视', format: '9:16 竖版 · 15s · 生活质感', offset: 230,
    title: '上班族的高蛋白午餐：5分钟，把鸡胸煎得鲜嫩多汁',
    body: '忙碌的工作日，也值得认真吃一顿。简单几步，给自己做一份热气腾腾的轻食午餐。',
    tags: ['#健康饮食', '#上班族午餐', '#家常轻食'] },
  { id: 'kuaishou', name: '快手', ch: '快', format: '9:16 竖版 · 15s · 老铁口吻', offset: 345,
    title: '5分钟出锅！这块香煎鸡胸嫩到爆汁，老铁们快试试',
    body: '不用去餐厅，在家也能做出外焦里嫩的鸡胸肉。高蛋白又顶饱，学会这道菜，一周午餐不重样！',
    tags: ['#美食教程', '#香煎鸡胸', '#简单又好吃', '#快手美食'] }
];
const PLATFORM_STAGE_TEXT = {
  waiting: '排队等待适配…',
  adapting: '正在适配画幅与封面安全区…',
  title: '正在按平台语气生成标题…',
  body: '正在生成平台正文文案…',
  tags: '正在生成话题标签…',
  delivering: '正在打包并提交分发队列…',
  done: '已同步投放包 · 本地模拟'
};

/* presentation templates: every generated version picks a distinct look */
const LOOKS = {
  direct: { lookId: 'direct', styleName: '直出说明版', art: 'A', kicker: '轻食新品 · 元气开场', lines: ['轻食新品尝鲜'], sub: '27g 高蛋白 · 5 分钟快煎', flag: '直出说明', title: '轻食新品尝鲜', series: ['把 27g 高蛋白和 5 分钟快煎说清楚，用香煎金黄的食物特写先建立食欲。', '轻食新品尝鲜：27g 高蛋白，5 分钟快煎。', '外焦里嫩不柴，午餐吃得香也吃得轻。'] },
  life: { lookId: 'life', styleName: '生活口语版', art: 'C', kicker: '朋友式唠嗑 · 生活感', lines: ['打工人的午餐', '也能香到犯规'], sub: '不用水煮 · 5 分钟喂饱自己', flag: '生活口语', title: '打工人的午餐，也能香到犯规', series: ['中午带饭，打开饭盒的那一刻，同事先凑了过来。', '鸡胸真的不用水煮，小火煎出焦香，切开还冒汁。', '打工人的午餐，5 分钟也能香到犯规。'] },
  hook: { lookId: 'hook', styleName: '强钩子版', art: 'B', kicker: '前 3 秒 · 口感反问', lines: ['还在吃', '又干又柴的鸡胸？'], sub: '切开还爆汁 · 5 分钟快煎', flag: '强钩子', title: '还在吃又干又柴的鸡胸？', series: ['还在吃又干又柴的鸡胸？先别划走。', '切开看看，汁水还锁在里面，外焦里嫩。', '27g 高蛋白、5 分钟快煎，午餐别再委屈自己。'] },
  warm: { lookId: 'warm', styleName: '暖调食欲版', art: 'B', kicker: '暖调特写 · 切开瞬间', lines: ['切开这一刻，', '汁水先馋到你'], sub: '外焦里嫩 · 27g 高蛋白', flag: '暖调食欲', title: '切开这一刻，汁水先馋到你', series: ['小火慢煎，焦糖色的表面泛着暖光。', '刀落下去，切开的那一刻，汁水先馋到你。', '外焦里嫩不柴，每一口都是 27g 高蛋白的底气。'] },
  rhythm: { lookId: 'rhythm', styleName: '快切节奏版', art: 'A', kicker: '3 连快切 · 30fps', lines: ['5 分钟，', '把午餐吃得像刚出锅'], sub: '外焦里嫩 · 一口爆汁', flag: '快切节奏', title: '5分钟，把午餐吃得像刚出锅', series: ['5 分钟，三连快切：下锅、翻面、切开。', '外焦里嫩，一口爆汁，字幕跟着鼓点走。', '把午餐吃得像刚出锅，27g 高蛋白刚刚好。'] },
  action: { lookId: 'action', styleName: '行动收口版', art: 'C', kicker: '收口有行动 · 明天吃什么', lines: ['5 分钟上桌，', '明天午餐就吃它'], sub: '外焦里嫩不柴 → 明天带饭就它', flag: '行动收口', title: '5分钟上桌，明天午餐就吃它', series: ['午餐吃什么？别再纠结了。', '香煎鸡胸外焦里嫩，切开还爆汁，5 分钟上桌。', '明天午餐就吃它。', '27g 高蛋白，现在就把食材备起来。'] },
  texture: { lookId: 'texture', styleName: '通勤质感版', art: 'C', kicker: '工作日午餐 · 轻食灵感', lines: ['打工人的轻食午餐', '5 分钟就能吃上'], sub: '27g 高蛋白 · 清爽不腻', flag: '通勤质感', title: '打工人的轻食午餐，5分钟就能吃上', series: ['忙碌的工作日，也值得认真吃一顿。', '通勤餐桌上的轻食午餐，清爽不腻，5 分钟就能吃上。', '27g 高蛋白，给下午留足精力。'] },
  memory: { lookId: 'memory', styleName: '品牌记忆版', art: 'A', kicker: '轻食新品 · 记住这口', lines: ['轻食新品 · 一口爆汁', '5 分钟上桌'], sub: '27g 高蛋白 · 外焦里嫩', flag: '品牌记忆', title: '轻食新品，一口爆汁5分钟上桌', series: ['轻食新品，一口爆汁的香煎鸡胸。', '记住这口鲜嫩：27g 高蛋白、5 分钟上桌。', '轻食新品，明天午餐就选它。'] }
};
const LOOK_ORDER = ['life', 'hook', 'warm', 'rhythm', 'action', 'texture', 'memory'];
const LOOK_SCORE_RULES = [
  { id: 'life', re: /生活|口语|朋友|聊天|唠嗑|接地气|日常|亲切|松弛|随性|烟火气/g },
  { id: 'hook', re: /更直接|直接一点|直接些|钩子|抓人|冲突|反问|痛点|冲击|吸睛|更狠|炸裂|开头/g },
  { id: 'warm', re: /暖|食欲|特写|爆汁|汁水|诱人|好吃|馋|画面|灯光|色温|焦糖/g },
  { id: 'rhythm', re: /节奏|快切|卡点|更快|快一点|快一些|快些|快一点|语速|转场|紧凑|高能/g },
  { id: 'action', re: /行动|号召|转化|收口|下单|结尾|购买|带饭|试试|收藏|关注|小黄车|立刻|马上/g },
  { id: 'memory', re: /品牌|记忆|落版|slogan|口号|轻食新品/gi }
];
const QA_ITEMS = ['时长/画幅', '前3秒钩子', '真实食欲', '卖点一致', '与本次描述相符'];
const EARLY_CHIPS = ['更偏健身增肌人群', '开头更直接一点', '节奏再快一些'];
const VERSION_CHIPS = ['更生活化，像朋友聊天', '开头更直接，3秒更抓人', '画面再暖一点，更有食欲', '收口再加一句行动号召'];
const EMPTY_HINT = '给新版补一句描述：想保留什么、改变什么';

/* ── final polish · visual design workbench catalog ─────────────────── */
const FRAME_ORDER = ['a', 'b', 'c'];
const FRAME_INFO = {
  a: { key: 'a', letter: 'A', short: '开场帧', role: '香煎金黄', fullName: '开场帧 · 香煎金黄', originalName: '原案 · 香煎金黄', originalId: 'orig-a', labelShort: '开场 · 香煎金黄' },
  b: { key: 'b', letter: 'B', short: '口感帧', role: '切开汁水', fullName: '口感帧 · 切开汁水', originalName: '原案 · 切开汁水', originalId: 'orig-b', labelShort: '口感 · 切开汁水' },
  c: { key: 'c', letter: 'C', short: '收口帧', role: '轻食餐桌', fullName: '收口帧 · 轻食餐桌', originalName: '原案 · 轻食餐桌', originalId: 'orig-c', labelShort: '收口 · 轻食餐桌' }
};
const VISUAL_STYLES = {
  warm: { id: 'warm', name: '暖调食欲', dot: '#ffb454' },
  dark: { id: 'dark', name: '暗调电影', dot: '#8ea8d8' },
  fresh: { id: 'fresh', name: '清透自然光', dot: '#86ead9' },
  close: { id: 'close', name: '近景特写', dot: '#ff9b78' },
  minimal: { id: 'minimal', name: '留白呼吸', dot: '#e8d4ae' },
  vivid: { id: 'vivid', name: '高饱和元气', dot: '#ff78b4' }
};
const VISUAL_STYLE_ORDER = ['warm', 'dark', 'fresh', 'close', 'minimal', 'vivid'];
const VISUAL_CHIPS = [
  { styleId: 'warm', text: '更暖更有食欲' },
  { styleId: 'dark', text: '高级暗调质感' },
  { styleId: 'fresh', text: '清透自然光' },
  { styleId: 'close', text: '特写更近' },
  { styleId: 'minimal', text: '留白更有呼吸' }
];
const VISUAL_STYLE_RULES = [
  { id: 'warm', re: /暖|金黄|焦香|焦糖|食欲|更黄|油光|热腾腾|诱人|暖调|暖色|浓郁|香气|滋滋/g },
  { id: 'dark', re: /暗调|暗黑|电影|高级|低调|深色|黑金|夜晚|沉稳|冷峻|大片|暗色|光影|质感/g },
  { id: 'fresh', re: /清透|自然光|清爽|通透|明亮|清新|干净|日系|自然|空气感|清亮|柔和日光|冷白|阳光|淡雅/g },
  { id: 'close', re: /特写|更近|近景|拉近|细节|放大|微距|纹理|汁水|爆汁|填满|凑近/g },
  { id: 'minimal', re: /留白|呼吸|简约|极简|新构图|构图|排版|杂志|空间感|简洁|干净背景|克制|空白/g },
  { id: 'vivid', re: /高饱和|鲜艳|元气|活泼|撞色|波普|多彩|饱和|艳丽|热烈|派对|糖果|荧光|霓彩|霓虹/g }
];
function makeOriginalDesign(frameKey) {
  const info = FRAME_INFO[frameKey];
  return { id: info.originalId, frame: frameKey, styleId: 'original', name: info.originalName, shortName: '原案', instruction: '', generated: false };
}
function createInitialVisualState() {
  const histories = {}, applied = {};
  FRAME_ORDER.forEach(f => { histories[f] = [makeOriginalDesign(f)]; applied[f] = FRAME_INFO[f].originalId; });
  return { applied, histories, seq: 0, lastAppliedFrame: null, lastAppliedDesignId: null, lastAppliedName: '' };
}
const STUDIO_PLACEHOLDER = '描述你想要的感觉，例如：再暖一点、更有食欲，突出金黄焦香…';

/* ── 02 · layout constants, state, pure helpers ─────────────────────── */
/* final polish: +72px breathing room between the production zone and the version stream.
   Production nodes stay at the top; the stream, master band and platforms move down together. */
const ZONE_GAP = 72;
const LAYOUT = {
  baseW: 1320, prodTop: 24, prodH: 384, prodBottom: 408,
  engineX: 1143, busY: 444 + ZONE_GAP,
  verHeadTop: 428 + ZONE_GAP, verTop: 462 + ZONE_GAP, cardW: 208, cardGap: 14, cardH: 330, verBottom: 792 + ZONE_GAP,
  railBottom: 792 + ZONE_GAP, platHeadTop: 831 + ZONE_GAP, platTop: 862 + ZONE_GAP, worldMinH: 1096 + ZONE_GAP,
  upperBottom: 428 + ZONE_GAP - 14, nodeMinY: 8, snapStep: 8, dragThreshold: 4
};
const NODE_DEFAULT_POS = {
  demand: { x: 0, y: 24 }, strategy: { x: 320, y: 24 }, script: { x: 320, y: 194 },
  visual: { x: 612, y: 24 }, voice: { x: 612, y: 276 }, engine: { x: 966, y: 24 }
};
const NODE_KEYS = ['demand', 'strategy', 'script', 'visual', 'voice', 'engine'];
function createDefaultNodePositions() {
  const out = {};
  NODE_KEYS.forEach(k => { out[k] = { x: NODE_DEFAULT_POS[k].x, y: NODE_DEFAULT_POS[k].y }; });
  return out;
}
let state = null;
let sendSeq = 0;
let toastSeq = 0;
let dragCtx = null;
let cameraRaf = 0;

const $ = id => document.getElementById(id);
function esc(value) {
  return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function normalizeText(value) { return String(value == null ? '' : value).replace(/\s+/g, ' ').trim(); }
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function nowTime() { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function defaultChatOpen() {
  /* Embedded panels have no prototype sidebar; 1500px of host slot matches the embed CSS breakpoint. */
  if (document.documentElement.getAttribute('data-mengbot-embedded') === 'true') return window.innerWidth >= 1500;
  return window.innerWidth >= 1720;
}

function createInitialState(epoch, speed, policy, chatOpen) {
  return {
    epoch, speed, policy, chatOpen: !!chatOpen,
    selectedVersion: null, baseVersion: null,
    versions: [], platforms: [], messages: [], typing: new Map(), livePatches: [],
    production: { demand: 'idle', strategy: 'idle', script: 'idle', visual: 'idle', voice: 'idle', engine: 'idle' },
    engineTask: { kind: 'waiting', n: null },
    busyGenerate: false, reviewBusy: false, reviewingN: null, distBusy: false,
    reviewToken: 0, distToken: 0, pickSeq: 0, rippleSeq: 0,
    msgSeq: 0, patchSeq: 0, openSeq: 0,
    started: false, phase: 'intake',
    hint: '', hintKind: 'info',
    voicePreview: false, player: null,
    nodePos: createDefaultNodePositions(),
    visual: createInitialVisualState(), visualQueue: [],
    worldW: LAYOUT.baseW, worldH: LAYOUT.worldMinH,
    camera: { scale: 1, tx: 0, ty: 0, userMoved: false }
  };
}

/* async sleep that tracks the live speed multiplier and aborts on reset */
function wait(ms, epoch) {
  return new Promise(resolve => {
    let acc = 0;
    let last = performance.now();
    const step = () => {
      if (!state || state.epoch !== epoch) { resolve(false); return; }
      const now = performance.now();
      acc += (now - last) * state.speed;
      last = now;
      if (acc >= ms) { resolve(true); return; }
      const remain = Math.max(4, (ms - acc) / Math.max(0.25, state.speed));
      setTimeout(step, Math.min(50, remain));
    };
    setTimeout(step, Math.min(50, ms / Math.max(0.25, (state ? state.speed : 1))));
  });
}

function getVersion(n) { return state.versions.find(v => v.n === n) || null; }
function maxVersionNumber() { return state.versions.reduce((max, v) => Math.max(max, v.n), 0); }
function latestReadyVersion() {
  const ready = state.versions.filter(v => v.status === 'ready');
  if (!ready.length) return null;
  return ready.reduce((a, b) => (b.n > a.n ? b : a));
}
function hasReadyCandidate() { return state.versions.some(v => v.status === 'ready'); }
function generatingVersion() { return state.versions.find(v => v.status === 'generating') || null; }
function cardX(n) { return (n - 1) * (LAYOUT.cardW + LAYOUT.cardGap); }
function cardCenter(n) { return cardX(n) + LAYOUT.cardW / 2; }
function lookOf(v) { return LOOKS[v.lookId] || LOOKS.direct; }

function scoreLooks(text) {
  let best = { id: null, count: 0 };
  for (const rule of LOOK_SCORE_RULES) {
    const hits = text.match(rule.re);
    const count = hits ? hits.length : 0;
    if (count > best.count) best = { id: rule.id, count };
  }
  return best;
}
/* choose a presentation for a freshly described version; never repeats a name */
function pickLook(instruction, n) {
  const scored = scoreLooks(instruction);
  const usedIds = new Set(state.versions.map(v => v.lookId).filter(Boolean));
  const usedNames = new Set(state.versions.map(v => v.name).filter(Boolean));
  const takeUnusedFrom = startId => {
    const start = LOOK_ORDER.indexOf(startId);
    const len = LOOK_ORDER.length;
    for (let i = 0; i < len; i++) {
      const id = LOOK_ORDER[(Math.max(0, start) + i) % len];
      if (!usedIds.has(id)) return id;
    }
    return null;
  };
  let chosenId = null;
  if (scored.id && !usedIds.has(scored.id)) chosenId = scored.id;
  if (!chosenId) chosenId = takeUnusedFrom(scored.id || LOOK_ORDER[0]);
  if (chosenId) {
    const tpl = LOOKS[chosenId];
    return Object.assign({}, tpl, { lines: tpl.lines.slice(), series: tpl.series.slice(), variant: false, matched: scored.id });
  }
  /* every look has been used: keep the matched family and give the edition a unique name */
  const base = LOOKS[scored.id || 'texture'] || LOOKS.texture;
  let styleName = base.styleName + ' · 精修第' + n + '稿';
  let guard = 0;
  while (usedNames.has(styleName) && guard < 60) { guard++; styleName = base.styleName + ' · 精修第' + (n + guard) + '稿'; }
  return Object.assign({}, base, { styleName, lines: base.lines.slice(), series: base.series.slice(), variant: true, matched: scored.id });
}

/* map an early human supplement to the production nodes it affects */
function detectTargets(text) {
  const targets = [];
  for (const rule of ROLE_RULES) {
    rule.re.lastIndex = 0;
    if (rule.re.test(text)) { targets.push(rule.key); rule.re.lastIndex = 0; }
  }
  if (!targets.length) return { generic: true, targets: ['strategy', 'script', 'visual', 'voice', 'engine'] };
  return { generic: false, targets };
}

function derivePhase() {
  if (!state) return 'intake';
  if (state.busyGenerate) return 'generating';
  if (state.reviewBusy) return 'reviewing';
  if (state.distBusy) return 'distributing';
  if (hasReadyCandidate()) {
    if (state.selectedVersion != null) {
      if (state.platforms.length === 4 && state.platforms.every(p => p.status === 'done')) return 'done';
      return 'distributing';
    }
    return 'awaiting';
  }
  return state.started ? 'producing' : 'intake';
}
function syncPhase() { state.phase = derivePhase(); return state.phase; }

function typingNameNow() {
  let name = null;
  state.typing.forEach(info => { name = info.name; });
  return name;
}

/* public, side-effect free snapshot for automation & QA */
function getSnapshot() {
  syncPhase();
  return {
    epoch: state.epoch,
    phase: state.phase,
    speed: state.speed,
    policy: state.policy,
    selectedVersion: state.selectedVersion,
    baseVersion: state.baseVersion,
    versions: state.versions.map(v => ({
      n: v.n, status: v.status, name: v.name, lookKey: v.lookId, note: v.note, parent: v.parent,
      instruction: v.instruction, autoReviewed: !!v.autoReviewed, autoHeld: !!v.autoHeld, score: v.score == null ? null : v.score,
      primaryArt: v.primaryArt || null, visualOverrides: v.visualOverrides ? Object.assign({}, v.visualOverrides) : null,
      originVisualDesignId: v.originVisualDesignId || null
    })),
    platforms: state.platforms.map(p => ({
      id: p.id, name: p.name, status: p.status, masterVersion: p.masterVersion,
      title: p.title, body: p.body, tags: p.tags.slice(), tagsDone: !!p.tagsDone
    })),
    typingName: typingNameNow(),
    busyGenerate: !!state.busyGenerate,
    busyAutoReview: !!state.reviewBusy,
    reviewingVersion: state.reviewingN,
    messageCount: state.messages.length,
    livePatches: state.livePatches.map(p => ({ id: p.id, text: p.text, targets: p.targets.slice(), generic: !!p.generic })),
    livePatchTexts: state.livePatches.map(p => p.text),
    started: !!state.started,
    worldW: state.worldW, worldH: state.worldH,
    chatOpen: !!state.chatOpen,
    hint: state.hint, hintKind: state.hintKind,
    voicePreview: !!state.voicePreview,
    nodePositions: NODE_KEYS.reduce((acc, k) => { acc[k] = { x: state.nodePos[k].x, y: state.nodePos[k].y }; return acc; }, {}),
    layoutCustomized: isLayoutCustomized(),
    visual: getVisualSnapshot(),
    visualQueue: state.visualQueue.map(j => ({ frame: j.frame, designId: j.designId, designName: j.designName, description: j.description })),
    studio: getStudioSnapshot()
  };
}

/* message model */
function nextMessageId() { state.msgSeq += 1; return 'm' + state.msgSeq; }
function addUserMessage(text, label, labelKind) {
  const msg = { id: nextMessageId(), role: 'user', text, label: label || '', labelKind: labelKind || '', time: nowTime() };
  state.messages.push(msg); return msg;
}
function addBotMessage(botKey, text, extra) {
  const msg = Object.assign({ id: nextMessageId(), role: 'bot', bot: botKey, text, time: nowTime() }, extra || {});
  state.messages.push(msg); return msg;
}
function addAutoMessage(text) { return addBotMessage('auto', text); }
function addSystemMessage(text) {
  const msg = { id: nextMessageId(), role: 'system', text, time: nowTime() };
  state.messages.push(msg); return msg;
}
function addQaMessage(versionN, score, note) {
  const msg = { id: nextMessageId(), role: 'qa', bot: 'qa', versionN, score, items: QA_ITEMS.slice(), note: note || '', time: nowTime() };
  state.messages.push(msg); return msg;
}

function renderToast(text) {
  const root = $('toastRoot'); if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast-item'; el.textContent = text;
  root.appendChild(el);
  const token = ++toastSeq;
  setTimeout(() => { el.classList.add('is-out'); setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 260); }, 2400);
  while (root.children.length > 3) root.removeChild(root.firstChild);
  return token;
}

/* ── 03 · canvas renderers: nodes, posters, versions, platforms, edges ─ */
function icon(name, size, extraClass) {
  const s = size || 14;
  return '<svg class="ic ' + (extraClass || '') + '" width="' + s + '" height="' + s + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
}
function syncWorldSize() {
  const count = state.versions.length;
  state.worldW = Math.max(LAYOUT.baseW, count ? count * LAYOUT.cardW + (count - 1) * LAYOUT.cardGap : LAYOUT.baseW);
  const world = $('world');
  if (world) { world.style.width = state.worldW + 'px'; world.style.height = state.worldH + 'px'; }
}
function statusBadge(status, idleText, runText, doneText) {
  const text = status === 'running' ? runText : status === 'done' ? doneText : idleText;
  return '<span class="n-status is-' + status + '"><i aria-hidden="true"></i>' + esc(text) + '</span>';
}
function dragGripHtml() {
  return '<span class="drag-grip" title="按住标题或空白处拖动节点" aria-hidden="true">' + icon('grip', 13) + '</span>';
}
function nodeAvatar(key) {
  const info = BOT_INFO[key];
  if (key === 'engine') return '<span class="n-ava tone-blue" aria-hidden="true">' + icon('cpu', 15) + '</span>';
  return '<span class="n-ava tone-' + info.tone + '" aria-hidden="true">' + esc(info.ch) + '</span>';
}
function patchHitsFor(key) { return state.livePatches.filter(p => p.targets.includes(key)); }
function patchTagHtml(key) {
  const hits = patchHitsFor(key);
  if (!hits.length) return '';
  const latest = hits[hits.length - 1];
  const count = hits.length > 1 ? ' ×' + hits.length : '';
  return '<div class="node-patch is-pulse" title="已纳入补充：' + esc(latest.text) + '"><span class="np-ico">' + icon('check', 10) + '</span><b>已纳入补充' + count + '</b><span class="np-text">· ' + esc(latest.text) + '</span></div>';
}

function demandNodeHtml() {
  const status = state.production.demand;
  const patches = state.livePatches;
  const statusHtml = status === 'done' ? statusBadge(status, '待输入', '输入中…', '已同步') : statusBadge(status, '待输入', '输入中…', '已同步');
  let patchArea = '';
  if (patches.length) {
    patchArea = '<div class="brief-note-label">' + icon('zap', 10) + '<span>实时补充</span><span class="count">' + patches.length + '</span></div><div class="brief-patches" aria-label="实时补充记录">' +
      patches.map(p => {
        const label = p.generic ? '全部后续生产节点' : p.targets.map(k => TARGET_LABELS[k] || k).join('、');
        return '<div class="live-patch" data-patch-id="' + esc(p.id) + '"><div class="lp-k">' + icon('zap', 9) + '实时补充</div><div class="lp-t">“' + esc(p.text) + '”</div><span class="lp-targets">已写入需求简报 · 同步 ' + esc(label) + '</span></div>';
      }).join('') + '</div>';
  } else {
    patchArea = '<div class="brief-empty">' + icon('edit', 13) + '<span>生产期间随时在右侧补充，团队会在这里追加注记，并原位修订受影响节点。</span></div>';
  }
  return '<article class="node demand is-' + status + '" data-node="demand" aria-label="需求简报" style="' + nodePosStyle('demand') + '">' +
    '<div class="n-head"><span class="n-ava tone-user" aria-hidden="true">你</span><div class="n-titles"><div class="n-title">需求简报</div><div class="n-role">你 · 需求输入</div></div>' + dragGripHtml() + statusHtml + '</div>' +
    '<div class="n-content" style="display:flex;flex-direction:column;min-height:0;flex:1">' +
      '<p class="brief-excerpt" title="' + esc(DEMAND_TEXT) + '">' + esc(DEMAND_EXCERPT) + '</p>' +
      '<div class="brief-meta"><span class="bm-left">' + icon('layers', 10) + '需求基线 · 7 项已锁定</span><span class="bm-rev">修订 <b>' + patches.length + '</b> 次</span></div>' +
      '<div class="brief-tags">' + DEMAND_TAGS.map(t => '<span class="btag">' + esc(t) + '</span>').join('') + '</div>' +
      patchArea +
    '</div></article>';
}

function strategyNodeHtml() {
  const st = state.production.strategy;
  return '<article class="node strategy is-' + st + '" data-node="strategy" aria-label="策略策划 Bot 卖点洞察" style="' + nodePosStyle('strategy') + '">' +
    '<div class="n-head">' + nodeAvatar('strategy') + '<div class="n-titles"><div class="n-title">策略策划 Bot</div><div class="n-role">卖点洞察 · 人群与沟通主线</div></div>' + dragGripHtml() + statusBadge(st, '待命', '策划中…', '已完成') + '</div>' +
    '<div class="n-content"><div class="sell-list">' +
      '<div class="sell-row"><i></i><span><b>27g 高蛋白</b> <span class="dot">·</span> 午餐扛饿主力</span></div>' +
      '<div class="sell-row"><i></i><span><b>5 分钟快煎</b> <span class="dot">·</span> 给忙碌午餐省时间</span></div>' +
      '<div class="sell-row"><i></i><span><b>外焦里嫩不柴</b> <span class="dot">·</span> 一口爆汁的记忆点</span></div>' +
    '</div>' + '<div style="flex:1"></div>' + patchTagHtml('strategy') + '</div></article>';
}

function scriptNodeHtml() {
  const st = state.production.script;
  const rows = [
    ['00–03s', '<b>反问开场</b>：又干又柴的午餐？'],
    ['03–10s', '<b>切开特写</b>：外焦里嫩还爆汁'],
    ['10–15s', '<b>利益收束</b>：27g 高蛋白 · 5 分钟快煎']
  ];
  return '<article class="node script is-' + st + '" data-node="script" aria-label="脚本编导 Bot 口播脚本与分镜" style="' + nodePosStyle('script') + '">' +
    '<div class="n-head">' + nodeAvatar('script') + '<div class="n-titles"><div class="n-title">脚本编导 Bot</div><div class="n-role">15s 口播脚本 · 三镜分镜</div></div>' + dragGripHtml() + statusBadge(st, '待命', '编写中…', '已完成') + '</div>' +
    '<div class="n-content"><div class="tc-list">' + rows.map(r => '<div class="tc-row"><span class="tc-time">' + r[0] + '</span><span class="tc-text">' + r[1] + '</span></div>').join('') + '</div>' + patchTagHtml('script') + '</div></article>';
}

function visualNodeHtml() {
  const st = state.production.visual;
  return '<article class="node visual is-' + st + '" data-node="visual" aria-label="视觉设计 Bot 三联原创食帖" style="' + nodePosStyle('visual') + '">' +
    '<div class="n-head">' + nodeAvatar('visual') + '<div class="n-titles"><div class="n-title">视觉设计 Bot</div><div class="n-role">三联原创食帖 · 点任意帧查看 / 重设计</div></div>' + dragGripHtml() + statusBadge(st, '待命', '设计中…', '已完成') + '</div>' +
    '<div class="n-content"><div class="triptych">' + FRAME_ORDER.map(f => {
      const info = FRAME_INFO[f];
      const appliedStyle = appliedStyleForFrame(f);
      return '<button type="button" class="tri visual-frame' + (appliedStyle !== 'original' ? ' is-redesigned' : '') + '" data-art="' + info.letter + '" data-frame="' + f + '" data-act="open-frame" aria-label="查看并重新设计 ' + esc(info.fullName) + '" title="点击查看 / 重设计 · ' + esc(info.fullName) + '">' +
        artWorkHtml(info.letter, 'prod-' + f, appliedStyle, false) + '<span class="tri-label">' + esc(info.labelShort) + '</span>' +
        '<span class="tri-hover" aria-hidden="true">' + icon('sparkles', 13) + '<span>查看 / 重设计</span></span></button>';
    }).join('') + '</div>' +
    '<div class="visual-notes"><span class="visual-note"><i></i>暖橙焦糖</span><span class="visual-note"><i></i>实拍质感</span><span class="visual-note"><i></i>特写优先</span></div>' +
    visualAppliedNoteHtml() +
    '<div style="flex:1"></div>' + patchTagHtml('visual') + '</div></article>';
}

function voiceNodeHtml() {
  const st = state.production.voice;
  const heights = [32, 55, 40, 72, 48, 88, 60, 42, 76, 96, 62, 46, 82, 54, 36, 68, 92, 58, 44, 78, 52, 86, 64, 40, 74, 94, 56, 48, 70, 90, 60, 38, 66, 84, 50, 72, 46, 58];
  const pressed = state.voicePreview ? 'true' : 'false';
  return '<article class="node voice is-' + st + '" data-node="voice" aria-label="配音旁白 Bot 节奏轨道" style="' + nodePosStyle('voice') + '">' +
    '<div class="n-head">' + nodeAvatar('voice') + '<div class="n-titles"><div class="n-title">配音旁白 Bot</div><div class="n-role">口语化年轻声线 · 节奏轨道</div></div>' + dragGripHtml() + statusBadge(st, '待命', '调音中…', '已完成') + '</div>' +
    '<div class="n-content"><div class="voice-row">' +
      '<button class="voice-btn" type="button" data-act="voice-preview" aria-pressed="' + pressed + '" aria-label="节奏预览（本地模拟，无真实音轨）" title="节奏预览 · 本地模拟，无真实音轨">' + icon(state.voicePreview ? 'pause' : 'play', 12) + '</button>' +
      '<div class="wave ' + (state.voicePreview ? 'is-playing' : '') + '" aria-hidden="true">' + heights.map((h, i) => '<i style="--h:' + h + '%;--i:' + i + '"></i>').join('') + '</div>' +
    '</div><div class="voice-tags"><span class="voice-tag">口语 · 中快节奏</span><span class="voice-tag">约 15s</span><span class="voice-tag">年轻声线</span></div>' +
    patchTagHtml('voice') + '</div></article>';
}

function engineNodeHtml() {
  const st = state.production.engine;
  const ready = state.versions.filter(v => v.status === 'ready');
  const gen = generatingVersion();
  const task = state.engineTask || {};
  let kicker = '样片流水线';
  let stateText = '';
  let subText = '';
  if (st === 'running') {
    if (task.kind === 'generate' && gen) {
      kicker = '正在生成新版';
      stateText = '正在按你的描述合成 v' + gen.n;
      subText = '生成描述：“' + gen.note + '”';
    } else {
      kicker = '正在生产首版';
      stateText = '正在合成样片 v1';
      subText = '整合脚本 · 画面 · 配音，渲染 15s 竖版样片';
    }
  } else if (!ready.length) {
    stateText = '等待上游生产结果';
    subText = '策略、脚本、视觉、配音就绪后自动开始合成';
  } else {
    stateText = '已产出 ' + ready.length + ' 个候选版本 · 全部保留';
    subText = '点任意版本卡的「＋ 新版」，可按描述继续合成';
  }
  let runText = '合成 v1 中';
  if (st === 'running') runText = task.kind === 'generate' && task.n ? '正在生成 v' + task.n + '…' : '正在生成 v1…';
  const proc = st === 'running' ? '' : (ready.length ? ' style="left:0;width:100%;opacity:.55"' : ' style="left:0;width:0"');
  const rows = state.versions.slice().sort((a, b) => a.n - b.n).map(v => {
    const genRow = v.status === 'generating';
    const note = genRow ? '生成中…' : (v.parent != null ? '基于 v' + v.parent : ((v.patchesAbsorbed && v.patchesAbsorbed.length) ? '吸收 ' + v.patchesAbsorbed.length + ' 条补充' : '初始需求'));
    return '<div class="eng-log-row ' + (genRow ? 'is-gen' : '') + '"><span class="el-dot"></span><span class="el-v">v' + v.n + '</span><span class="el-name">' + esc(v.name) + '</span><span class="el-note">' + esc(note) + '</span></div>';
  }).join('');
  return '<article class="node engine is-' + st + '" data-node="engine" aria-label="样片生成引擎" style="' + nodePosStyle('engine') + '">' +
    '<div class="n-head"><span class="n-ava tone-blue" aria-hidden="true">' + icon('cpu', 15) + '</span><div class="n-titles"><div class="n-title">样片生成引擎</div><div class="n-role">工具节点 · 合成候选版本并追加到版本流</div></div>' + dragGripHtml() + statusBadge(st, '待命', runText, '已产出 ' + ready.length + ' 版') + '</div>' +
    '<div class="n-content">' +
      '<div class="engine-hero"><div class="eng-orbit" aria-hidden="true">' + icon('film', 21) + '</div><div class="eng-copy"><span class="eng-kicker">' + esc(kicker) + '</span><span class="eng-state">' + esc(stateText) + '</span><span class="eng-sub" title="' + esc(subText) + '">' + esc(subText) + '</span></div></div>' +
      '<div class="eng-prog" aria-hidden="true"><i' + proc + '></i></div>' +
      '<div class="eng-metrics"><div class="em-cell' + (ready.length ? ' is-accent' : '') + '"><span>候选版本</span><b>' + ready.length + '<small>版</small></b></div><div class="em-cell' + (state.selectedVersion != null ? ' is-accent' : '') + '"><span>当前母版</span><b>' + (state.selectedVersion != null ? 'v' + state.selectedVersion : '—') + '</b></div><div class="em-cell"><span>实时补充</span><b>' + state.livePatches.length + '<small>条</small></b></div></div>' +
      '<div class="eng-log"><div class="eng-log-title"><span>产出记录</span><span>旧的都保留</span></div>' + (rows || '<div class="eng-empty">' + icon('sparkles', 13) + '<span>尚无候选版本，引擎待命。首条样片 v1 会自动出现在下方版本流。</span></div>') + '</div>' +
      patchTagHtml('engine') +
    '</div></article>';
}

function renderNodes() {
  const host = $('prodLayer'); if (!host) return;
  /* never rebuild nodes under an active pointer: keep capture & drag alive, catch up on release */
  if (nodeDrag) { nodeRenderDeferred = true; return; }
  /* keyed, per-node DOM reconciliation: only the node whose markup changed is replaced.
     Unrelated controls keep their live DOM (and an in-flight click keeps its target). */
  const pieces = { demand: demandNodeHtml(), strategy: strategyNodeHtml(), script: scriptNodeHtml(), visual: visualNodeHtml(), voice: voiceNodeHtml(), engine: engineNodeHtml() };
  NODE_KEYS.forEach(key => {
    const html = pieces[key];
    const existing = host.querySelector('.node[data-node="' + key + '"]');
    if (existing && existing.__mengHtml === html) return;
    const holder = document.createElement('div');
    holder.innerHTML = html;
    const fresh = holder.firstElementChild;
    if (!fresh) return;
    fresh.__mengHtml = html;
    if (existing) existing.replaceWith(fresh); else host.appendChild(fresh);
  });
  const brief = host.querySelector('.brief-patches');
  if (brief) brief.scrollTop = brief.scrollHeight;
  const log = host.querySelector('.eng-log');
  if (log) log.scrollTop = log.scrollHeight;
}

/* original inline SVG artwork; ui is unique per mounted poster */
function artFor(letter, uid) {
  if (letter === 'B') return artLightB(uid);
  if (letter === 'C') return artLightC(uid);
  return artLightA(uid);
}
function posterHtml(lookId, uid, visualOverrides, primaryArt) {
  const t = LOOKS[lookId] || LOOKS.direct;
  const artLetter = String(primaryArt || t.art).toUpperCase();
  const styleId = (visualOverrides && visualOverrides[artLetter.toLowerCase()]) || 'original';
  const flag = t.flag ? '<span class="p-flag">' + esc(t.flag) + '</span>' : '';
  return '<div class="poster look-' + t.lookId + '">' + artWorkHtml(artLetter, uid, styleId, false) + '<div class="poster-tint"></div>' + flag +
    '<div class="poster-copy"><span class="p-kicker">' + esc(t.kicker) + '</span><div class="p-lines">' + t.lines.map(l => '<span>' + esc(l) + '</span>').join('') + '</div><span class="p-sub">' + esc(t.sub) + '</span></div></div>';
}

function generatingCardHtml(v) {
  const look = lookOf(v);
  return '<article class="vcard version-card is-generating" data-version="' + v.n + '" data-status="generating" aria-label="v' + v.n + ' 根据描述生成中">' +
    '<div class="vhead"><span class="vnum">v' + v.n + '</span><span class="vname">' + esc(look.styleName) + '</span><span class="vparent">基于 v' + v.parent + '</span></div>' +
    '<div class="v-gen-skel">' + icon('sparkles', 20) + '<b>正在生成 v' + v.n + '…</b><small>' + esc(look.flag || '新候选') + ' · 渲染中</small></div>' +
    '<div class="v-gen-status"><i aria-hidden="true"></i>根据描述生成中 · 即将追加为新版本</div>' +
    '<div class="v-meta"><span class="v-note-k">生成描述</span></div>' +
    '<div class="v-note-t" title="' + esc(v.note) + '">“' + esc(v.note) + '”</div>' +
    '<div class="v-gen-bar"><div class="v-gen-track"><i></i></div><div class="v-gen-caption"><span>' + esc(look.styleName) + '</span><span>不覆盖任何旧版</span></div></div>' +
    '</article>';
}
function readyCardHtml(v) {
  const look = lookOf(v);
  const current = state.selectedVersion === v.n;
  const latest = latestReadyVersion();
  const pending = !current && state.policy === 'manual' && latest && latest.n === v.n && !v.autoReviewed;
  const statusText = current ? '当前采用 · 成片母版' : (pending ? '可用候选 · 待你选用' : '可用候选');
  const cls = 'vcard version-card is-ready' + (current ? ' is-current' : '') + (pending ? ' is-pending' : '') + (state.baseVersion === v.n ? ' is-base' : '');
  const parentChip = v.parent != null ? '<span class="vparent">基于 v' + v.parent + '</span>' : '';
  const useLabel = current ? '当前采用' : '采用此版';
  const useAria = current ? ('v' + v.n + ' 当前采用 · 成片母版') : ('采用 v' + v.n + ' 作为当前版本');
  return '<article class="' + cls + '" data-version="' + v.n + '" data-status="ready" data-look="' + esc(v.lookId) + '" aria-label="v' + v.n + ' ' + esc(v.name) + '">' +
    '<div class="vhead"><span class="vnum">v' + v.n + '</span><span class="vname">' + esc(v.name) + '</span>' + parentChip + '</div>' +
    '<button class="v-poster" type="button" data-act="open" data-version="' + v.n + '" aria-label="模拟播放预览 v' + v.n + ' ' + esc(v.name) + '" title="点击模拟预览 · 15s">' + posterHtml(v.lookId, 'vc-' + v.n, v.visualOverrides, v.primaryArt) + '<span class="v-play" aria-hidden="true">' + icon('play', 11) + '</span></button>' +
    '<div class="v-status"><i aria-hidden="true"></i><span>' + statusText + '</span></div>' +
    '<div class="v-meta"><span class="v-note-k">生成描述</span></div>' +
    '<div class="v-note-t" title="' + esc(v.note) + '">“' + esc(v.note) + '”</div>' +
    '<div class="v-actions">' +
      '<button class="v-act v-use" type="button" data-act="use" data-version="' + v.n + '" aria-label="' + esc(useAria) + '"' + (current ? ' disabled' : '') + '>' + useLabel + '</button>' +
      '<button class="v-act v-new" type="button" data-act="new" data-version="' + v.n + '" aria-label="基于 v' + v.n + ' 生成新版" title="基于 v' + v.n + ' 再生成一版"' + (state.busyGenerate ? ' disabled' : '') + '>＋ 新版</button>' +
    '</div></article>';
}

function renderVersions() {
  const host = $('versions'); if (!host) return;
  let streamHtml = state.versions.slice().sort((a, b) => a.n - b.n).map(v => v.status === 'generating' ? generatingCardHtml(v) : readyCardHtml(v)).join('');
  /* decorative, non-interactive growth hint — never a version, never counted */
  if (!state.versions.length) {
    streamHtml += '<div class="v-ghost is-birth" aria-hidden="true"><span class="vg-ico">' + icon('sparkles', 17) + '</span><b>' + (state.production.engine === 'running' ? 'v1 正在这里生长…' : '第一条样片会在这里出现') + '</b><small>首条样片自动追加，生产节点始终留在原位</small></div>';
  } else if (!generatingVersion() && state.versions.length < 6) {
    streamHtml += '<div class="v-ghost" aria-hidden="true"><span class="vg-ico">' + icon('plus', 17) + '</span><b>下一版在这里生长</b><small>点版本卡的「＋ 新版」，或在右侧直接描述想保留和改变的地方</small></div>';
  }
  /* only touch the stream DOM when its rendered state actually changed:
     this keeps in-flight clicks/touches on card buttons from losing their target */
  if (host.__mengHtml !== streamHtml) { host.innerHTML = streamHtml; host.__mengHtml = streamHtml; }
  const head = $('verHead');
  const ready = state.versions.filter(v => v.status === 'ready');
  const maxN = maxVersionNumber();
  let meta;
  if (!state.versions.length) {
    meta = '<span>尚无候选版本</span><span class="sep"></span><span>' + (state.production.engine === 'running' ? '首条样片 v1 生成中…' : '首条样片会自动落在这条生长线上') + '</span>';
  } else {
    meta = '<span><b>v' + Math.min.apply(null, state.versions.map(v => v.n)) + '–v' + maxN + '</b> 并存</span><span class="sep"></span>' +
      (state.selectedVersion != null ? '<span>当前采用 <b>v' + state.selectedVersion + '</b> · 成片母版</span>' : '<span>' + (state.policy === 'manual' ? '等你选用母版' : '等待质检建议') + '</span>') +
      '<span class="sep"></span><span>' + ready.length + ' 个可用候选' + (generatingVersion() ? ' · 1 个生成中' : '') + '</span>';
  }
  head.style.width = state.worldW + 'px';
  head.innerHTML = '<span class="zh-title"><i aria-hidden="true"></i>版本流 · 持续生长</span><span class="zh-meta">' + meta + '</span><span class="zh-hint">每一版都保留 · 点「采用此版」可随时回选 · 点「＋ 新版」带描述继续生成</span>';
}

/* platforms */
function createPlatforms(masterVersion) {
  return PLATFORM_PRESETS.map(p => ({
    id: p.id, name: p.name, ch: p.ch, format: p.format, offset: p.offset,
    masterVersion, status: 'waiting', title: '', body: '', tags: [], tagsDone: false,
    titleFull: p.title, bodyFull: p.body, tagsFull: p.tags.slice(), ripple: false, doneAt: null
  }));
}
function resetPlatformsForMaster(n) {
  state.platforms.forEach(p => {
    p.masterVersion = n; p.status = 'waiting'; p.title = ''; p.body = ''; p.tags = []; p.tagsDone = false; p.ripple = false; p.doneAt = null;
  });
}
function renderPlatforms() {
  const host = $('platforms'), ghost = $('platGhost'), head = $('platHead');
  if (!host || !ghost || !head) return;
  syncWorldSize();
  if (!state.platforms.length) {
    host.innerHTML = '';
    ghost.hidden = false;
    ghost.innerHTML = PLATFORM_PRESETS.map(p => '<div class="plat-slot"><span class="ps-ico">' + esc(p.ch) + '</span><b>' + esc(p.name) + '</b><small>等待成片母版</small></div>').join('');
    head.innerHTML = '<span class="zh-title"><i aria-hidden="true"></i>成片分发</span><span class="zh-meta">当前还没有采用版本 · 选定母版后，自动为 4 个平台适配投放包</span>';
    state.worldH = LAYOUT.worldMinH;
    syncWorldSize();
    return;
  }
  ghost.hidden = true; ghost.innerHTML = '';
  head.innerHTML = '<span class="zh-title"><i aria-hidden="true"></i>成片分发</span><span class="zh-meta">当前母版 <b>v' + state.selectedVersion + '</b><span class="sep"></span>4 个平台投放包' + (state.platforms.every(p => p.status === 'done') ? '已同步' : '同步中') + ' · 本地模拟</span>';
  host.innerHTML = state.platforms.map(p => {
    const active = ['adapting', 'title', 'body', 'tags', 'delivering'].includes(p.status) || (p.status === 'waiting' && state.distBusy);
    const cls = 'plat platform-card is-' + p.status + (active ? ' is-active' : '') + (p.status === 'done' ? ' is-done' : '') + (p.ripple ? ' is-refreshing' : '');
    return '<article class="' + cls + '" data-platform="' + esc(p.id) + '" data-status="' + esc(p.status) + '" aria-label="' + esc(p.name) + ' 投放包 · 母版 v' + p.masterVersion + '">' +
      '<div class="p-head"><span class="p-ico" aria-hidden="true">' + esc(p.ch) + '</span><div class="p-name-wrap"><span class="p-name">' + esc(p.name) + '</span><span class="p-format">' + esc(p.format) + '</span></div><span class="p-master">母版 v' + p.masterVersion + '</span></div>' +
      '<div class="p-title' + (p.status === 'title' ? ' is-typing' : '') + '" data-pf="title">' + esc(p.title) + '</div>' +
      '<div class="p-body' + (p.status === 'body' ? ' is-typing' : '') + '" data-pf="body">' + esc(p.body) + '</div>' +
      '<div class="p-tags" data-pf="tags">' + p.tags.map(t => '<span class="ptag">' + esc(t) + '</span>').join('') + '</div>' +
      '<div class="p-foot"><i aria-hidden="true"></i><span class="pf-text">' + esc(PLATFORM_STAGE_TEXT[p.status] || '') + '</span></div>' +
      '</article>';
  }).join('');
  let tallest = 214;
  host.querySelectorAll('.plat').forEach(el => { tallest = Math.max(tallest, el.offsetHeight || 0); });
  state.worldH = Math.max(LAYOUT.worldMinH, LAYOUT.platTop + tallest + 16);
  syncWorldSize();
  renderTopbar();
}
function updatePlatformText(p, field) {
  const el = document.querySelector('.plat[data-platform="' + p.id + '"] [data-pf="' + field + '"]');
  if (el) el.textContent = p[field];
}

/* directed edges on the same world */
function renderEdges() {
  const svg = $('edges'); if (!svg) return;
  const pd = state.production;
  const strokeClass = target => pd[target] === 'running' ? 'is-on' : pd[target] === 'done' ? 'is-done' : '';
  const r2 = n => Math.round(n * 100) / 100;
  const rx = k => getNodeRect(k);
  /* horizontal flow: source right-middle port → target left-middle port, cubic midpoint */
  const hflow = (x1, y1, x2, y2) => {
    const mx = (x1 + x2) / 2;
    return 'M' + r2(x1) + ' ' + r2(y1) + ' C' + r2(mx) + ' ' + r2(y1) + ' ' + r2(mx) + ' ' + r2(y2) + ' ' + r2(x2) + ' ' + r2(y2);
  };
  /* vertical hand-off: source bottom-middle port → target top-middle port */
  const vflow = (x1, y1, x2, y2) => {
    const my = (y1 + y2) / 2;
    return 'M' + r2(x1) + ' ' + r2(y1) + ' C' + r2(x1) + ' ' + r2(my) + ' ' + r2(x2) + ' ' + r2(my) + ' ' + r2(x2) + ' ' + r2(y2);
  };
  const demand = rx('demand'), strategy = rx('strategy'), script = rx('script'), visual = rx('visual'), voice = rx('voice'), engine = rx('engine');
  let s = '<defs><linearGradient id="masterStroke" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6aa9ff"/><stop offset=".55" stop-color="#58d6ee"/><stop offset="1" stop-color="#62ecd2"/></linearGradient>' +
    '<marker id="arrowMaster" viewBox="0 0 10 10" refX="8.2" refY="5" markerWidth="6.2" markerHeight="6.2" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#6fe6da"/></marker></defs>';
  /* demand → strategy → script → (visual | voice) → engine. Every path is derived from live node rectangles. */
  s += '<path class="edge ' + strokeClass('strategy') + '" data-edge="demand-strategy" d="' + hflow(demand.right, demand.cy, strategy.x, strategy.cy) + '"/>';
  s += '<path class="edge ' + strokeClass('script') + '" data-edge="strategy-script" d="' + vflow(strategy.cx, strategy.bottom, script.cx, script.y) + '"/>';
  s += '<path class="edge ' + strokeClass('visual') + '" data-edge="script-visual" d="' + hflow(script.right, script.cy, visual.x, visual.cy) + '"/>';
  s += '<path class="edge ' + strokeClass('voice') + '" data-edge="script-voice" d="' + hflow(script.right, script.cy, voice.x, voice.cy) + '"/>';
  s += '<path class="edge ' + strokeClass('engine') + '" data-edge="visual-engine" d="' + hflow(visual.right, visual.cy, engine.x, engine.y + 148) + '"/>';
  s += '<path class="edge ' + strokeClass('engine') + '" data-edge="voice-engine" d="' + hflow(voice.right, voice.cy, engine.x, engine.y + 268) + '"/>';
  /* engine growth bus feeds every candidate slot without replacing earlier ones */
  const vers = state.versions.slice().sort((a, b) => a.n - b.n);
  if (vers.length) {
    const firstC = cardCenter(vers[0].n);
    const lastC = cardCenter(vers[vers.length - 1].n);
    const ex = engine.cx;
    const left = Math.min(firstC, ex);
    const right = Math.max(lastC, ex);
    const busOn = state.busyGenerate || !!generatingVersion();
    s += '<path class="edge rail trunk ' + (busOn ? 'is-on' : 'is-done') + '" data-edge="engine-growth" d="M' + r2(ex) + ' ' + r2(engine.bottom) + ' L' + r2(ex) + ' ' + LAYOUT.busY + '"/>';
    s += '<path class="edge rail rail-h ' + (busOn ? 'is-on' : 'is-done') + '" d="M' + r2(left) + ' ' + LAYOUT.busY + ' L' + r2(right) + ' ' + LAYOUT.busY + '"/>';
    s += '<circle class="edge-dot ' + (busOn ? 'is-on' : 'is-done') + '" data-dot="engine-growth" cx="' + r2(ex) + '" cy="' + LAYOUT.busY + '" r="2.6"/>';
    vers.forEach(v => {
      const cx = cardCenter(v.n);
      const on = v.status === 'generating';
      s += '<path class="edge branch ' + (on ? 'is-on' : 'is-done') + '" d="M' + cx + ' ' + LAYOUT.busY + ' L' + cx + ' ' + LAYOUT.verTop + '"/>';
      s += '<circle class="edge-dot ' + (on ? 'is-on' : 'is-done') + '" cx="' + cx + '" cy="' + LAYOUT.busY + '" r="2.4"/>';
    });
  }
  /* current master card fans out to the four destination nodes */
  if (state.selectedVersion != null && state.platforms.length) {
    const master = getVersion(state.selectedVersion);
    if (master && master.status === 'ready') {
      const sx = cardCenter(master.n), sy = LAYOUT.verTop + LAYOUT.cardH;
      const flowing = state.platforms.some(p => p.status !== 'done');
      state.platforms.forEach((p, i) => {
        const pxc = i * 334 + 159;
        const d = 'M ' + sx + ' ' + sy + ' C ' + sx + ' ' + (sy + 46) + ', ' + pxc + ' ' + (LAYOUT.platTop - 44) + ', ' + pxc + ' ' + (LAYOUT.platTop - 3);
        s += '<path class="edge master ' + (flowing ? 'is-flowing' : '') + '" data-master="' + master.n + '" data-to="' + p.id + '" d="' + d + '" marker-end="url(#arrowMaster)"/>';
      });
      s += '<circle class="master-src-halo" cx="' + sx + '" cy="' + sy + '" r="7"/><circle class="master-src" cx="' + sx + '" cy="' + sy + '" r="3"/>';
    }
  }
  svg.innerHTML = s;
}

/* ── 04 · topbar, team roster, chat timeline, composer chrome ───────── */
function renderTopbar() {
  const phase = derivePhase();
  state.phase = phase;
  const gen = generatingVersion();
  const doneCount = state.platforms.filter(p => p.status === 'done').length;
  let label = '团队待命中', tone = 'blue';
  if (phase === 'producing') { label = '团队实时协作'; tone = 'blue'; }
  else if (phase === 'generating') { label = '样片生成中' + (gen ? ' · v' + gen.n : ''); tone = 'blue'; }
  else if (phase === 'awaiting') { label = state.policy === 'manual' ? '等待你选用母版' : '样片已就绪'; tone = 'amber'; }
  else if (phase === 'reviewing') { label = '质检自动审核中' + (state.reviewingN ? ' · v' + state.reviewingN : ''); tone = 'teal'; }
  else if (phase === 'distributing') { label = '多平台分发中 · ' + doneCount + '/4'; tone = 'teal'; }
  else if (phase === 'done') { label = '已完成 · 可继续调整'; tone = 'mint'; }
  const live = $('liveState');
  if (live) { live.dataset.tone = tone; $('liveStateText').textContent = label; }
  const manual = state.policy === 'manual';
  const pbtn = $('policyBtn');
  if (pbtn) {
    pbtn.classList.toggle('is-manual', manual);
    $('policyText').textContent = manual ? '审核授权：人工确认 · 你来选用' : '审核授权：自动 · 质检审片 Bot';
    pbtn.title = manual ? '审核授权：人工确认（新版本等你点「采用此版」）' : '审核授权：自动 · 质检审片 Bot（自动评估并采用新版）';
  }
  document.querySelectorAll('.policy-opt').forEach(btn => btn.setAttribute('aria-checked', btn.dataset.policy === state.policy ? 'true' : 'false'));
  document.querySelectorAll('.speed-group [data-speed]').forEach(btn => btn.setAttribute('aria-pressed', Number(btn.dataset.speed) === state.speed ? 'true' : 'false'));
  const app = $('app');
  if (app) app.classList.toggle('chat-closed', !state.chatOpen);
  const toggle = $('chatToggle');
  if (toggle) {
    toggle.setAttribute('aria-pressed', state.chatOpen ? 'true' : 'false');
    toggle.setAttribute('aria-label', state.chatOpen ? '收起协作对话' : '展开协作对话');
    toggle.title = state.chatOpen ? '收起协作对话' : '展开协作对话';
  }
  const fab = $('chatFab');
  if (fab) { fab.setAttribute('aria-hidden', 'true'); fab.tabIndex = -1; }
  syncRestoreButton();
}

function renderTeam() {
  const host = $('teamRow'); if (!host) return;
  const order = ['strategy', 'script', 'visual', 'voice', 'qa'];
  const avatars = order.map(k => {
    const info = BOT_INFO[k];
    if (k === 'qa') {
      const off = state.policy !== 'auto';
      return '<span class="t-ava tone-qa' + (off ? ' is-off' : '') + '" title="质检审片 Bot · ' + (off ? '自动审核未授权，等待你人工确认' : '已授权自动审核') + '">' + icon('shield', 13) + '</span>';
    }
    return '<span class="t-ava tone-' + info.tone + '" title="' + esc(info.name) + ' · ' + esc(info.role) + '">' + esc(info.ch) + '</span>';
  }).join('');
  const note = state.policy === 'auto'
    ? '<b>5 位成员</b> · 质检审片 Bot 已授权自动审核'
    : '<b>5 位成员</b> · 人工确认中，质检 Bot 不自动采用';
  host.innerHTML = avatars + '<span class="team-note' + (state.policy === 'manual' ? ' is-manual' : '') + '">' + note + '</span>';
}

function divisionHtml() {
  return '<div class="division"><div class="division-head"><span>内容增长组 · 4 Bots 分工</span><span>同一张画布 · 并行协作</span></div>' +
    DIVISION.map(d => '<div class="div-row"><span class="d-ava tone-' + d.tone + '" aria-hidden="true">' + esc(d.ch) + '</span><div class="d-text"><strong>' + esc(d.name) + '</strong>' + esc(d.desc) + '</div></div>').join('') + '</div>';
}
function qaCardHtml(msg) {
  const note = msg.note || ('符合最初需求' + (state.livePatches.length ? '与 ' + state.livePatches.length + ' 条实时补充' : ''));
  const checks = (msg.items || QA_ITEMS).map(item => '<span class="qa-check"><span>' + esc(item) + '</span><b aria-hidden="true">✓</b></span>').join('');
  return '<div class="msg qa"><div class="qa-card">' +
    '<div class="qa-head"><span class="qa-ava" aria-hidden="true">' + icon('shield', 15) + '</span><div class="qa-who"><strong>质检审片 Bot</strong><span>独立质检角色 · 非生产者 · 自动授权已开启</span></div><span class="qa-chip">本地预设评估</span></div>' +
    '<div class="qa-main"><div class="qa-score" aria-label="质量评分 ' + msg.score + ' 分"><b>' + msg.score + '</b><small>质量分</small></div><div class="qa-verdict"><b>自动审核 · 建议采用 v' + msg.versionN + '</b><small>' + esc(note) + '</small></div></div>' +
    '<div class="qa-checks">' + checks + '</div>' +
    '<div class="qa-foot"><span>逐项符合 · 建议作为成片母版</span><span>本地模拟 · 不代表真实模型判断</span></div>' +
    '</div></div>';
}
function messageHtml(msg) {
  if (msg.role === 'system') return '<div class="msg system">' + esc(msg.text) + '</div>';
  if (msg.role === 'qa') return qaCardHtml(msg);
  if (msg.role === 'user') {
    const tag = msg.label ? '<span class="mtag ' + esc(msg.labelKind || 'version') + '">' + esc(msg.label) + '</span>' : '';
    return '<div class="msg user"><div class="bubble-meta">' + tag + '<span>' + esc(msg.time) + '</span></div><div class="bubble">' + esc(msg.text) + '</div></div>';
  }
  const info = BOT_INFO[msg.bot] || BOT_INFO.team;
  const ava = msg.bot === 'qa' ? icon('shield', 14) : esc(info.ch);
  const role = '<span class="m-role' + (info.autoRole ? ' is-auto' : '') + '">' + esc(info.role) + '</span>';
  const extra = msg.division ? divisionHtml() : '';
  return '<div class="msg bot ' + (msg.division ? 'is-quote' : '') + '"><span class="m-ava tone-' + info.tone + '" aria-hidden="true">' + ava + '</span><div class="m-main"><div class="m-head"><span class="m-name">' + esc(info.name) + '</span>' + role + '<span class="m-time">' + esc(msg.time) + '</span></div><div class="m-body">' + esc(msg.text) + '</div>' + extra + '</div></div>';
}
function typingRowHtml(t) {
  const ava = t.tone === 'qa' ? icon('shield', 14) : (t.ch || '·');
  const verb = t.verb || '正在输入';
  return '<div class="typing-row" data-typing="' + esc(t.name) + '"><span class="m-ava tone-' + esc(t.tone || 'team') + '" aria-hidden="true">' + ava + '</span><span class="t-copy"><b>' + esc(t.name) + '</b><span>' + esc(verb) + '</span><span class="tdots" aria-hidden="true"><i></i><i></i><i></i></span></span></div>';
}
function renderChat() {
  const list = $('chatList'), scroll = $('chatScroll'); if (!list || !scroll) return;
  let html = state.messages.map(messageHtml).join('');
  state.typing.forEach(t => { html += typingRowHtml(t); });
  if (!html) html = '<div class="chat-empty">团队已就位，需求会自动发送并在这张画布上持续生长。</div>';
  list.innerHTML = html;
  scroll.scrollTop = scroll.scrollHeight;
}

function autoGrowInput() {
  const ta = $('composerInput'); if (!ta) return;
  ta.style.height = 'auto';
  const next = Math.max(40, Math.min(92, ta.scrollHeight || 40));
  ta.style.height = next + 'px';
}
function syncSendButton() {
  const ta = $('composerInput'), btn = $('sendBtn'); if (!ta || !btn) return;
  const busy = state.busyGenerate;
  const hasText = normalizeText(ta.value).length > 0;
  btn.disabled = busy || !hasText;
  btn.title = busy ? '正在生成新版本，完成后可继续发送' : '发送（Enter）';
}
function renderComposerChrome() {
  const ctx = $('composerCtx'), chips = $('chips'), ta = $('composerInput'), box = $('composerBox'), hint = $('composerHint');
  if (!ctx || !chips || !ta || !box || !hint) return;
  const busy = state.busyGenerate;
  const gen = generatingVersion();
  const ready = state.versions.filter(v => v.status === 'ready');
  const hasReady = ready.length > 0;
  const latest = latestReadyVersion();
  let ctxHtml = '';
  if (busy && gen) {
    ctxHtml = '<span class="ctx-chip is-busy">' + icon('sparkles', 11) + '正在生成 v' + gen.n + ' · 基于 v' + gen.parent + '</span><span class="ctx-hint">先在输入框写好下一句，完成后即可继续补充</span>';
  } else if (hasReady) {
    if (state.baseVersion != null && getVersion(state.baseVersion)) {
      ctxHtml = '<span class="ctx-chip">' + icon('plus', 11) + '基于 v' + state.baseVersion + ' 生成新版</span><button class="ctx-cancel" id="ctxCancel" type="button" aria-label="取消指定基底，回到默认选择" title="取消指定基底">' + icon('x', 11) + '</button><span class="ctx-hint">在下方写描述并发送，追加为新版本，不覆盖旧版</span>';
    } else if (state.selectedVersion != null) {
      ctxHtml = '<span class="ctx-chip">' + icon('sparkles', 11) + '将基于当前采用 v' + state.selectedVersion + ' 生成新版</span><span class="ctx-hint">也可点任意版本卡的「＋ 新版」指定基底</span>';
    } else if (latest) {
      ctxHtml = '<span class="ctx-chip">' + icon('sparkles', 11) + '将基于最新候选 v' + latest.n + ' 生成新版</span><span class="ctx-hint">点「采用此版」可先选定母版，再继续迭代</span>';
    }
  } else {
    ctxHtml = '<span class="ctx-chip is-live">' + icon('zap', 11) + '实时补充 · 增量写入需求与生产节点</span><span class="ctx-hint">不重开流程，自动演示照常继续</span>';
  }
  /* stable composer chrome: avoid replacing clickable nodes on every progress tick */
  if (ctx.__mengHtml !== ctxHtml) { ctx.innerHTML = ctxHtml; ctx.__mengHtml = ctxHtml; }
  const chipList = hasReady ? VERSION_CHIPS : EARLY_CHIPS;
  const chipsHtml = chipList.map(text => '<button class="chip" type="button" data-chip="' + esc(text) + '"' + (busy ? ' disabled' : '') + '>' + esc(text) + '</button>').join('');
  if (chips.__mengHtml !== chipsHtml) { chips.innerHTML = chipsHtml; chips.__mengHtml = chipsHtml; }
  let placeholder;
  if (busy && gen) placeholder = '正在生成 v' + gen.n + '，完成后可继续补充…';
  else if (hasReady) {
    placeholder = (state.baseVersion != null && getVersion(state.baseVersion))
      ? '基于 v' + state.baseVersion + ' 再生成：描述你想保留/改变什么…'
      : '描述你想保留或改变什么，发送后生成新版…';
  } else placeholder = '想补充什么？例如：更偏健身增肌人群…';
  if (ta.placeholder !== placeholder) ta.placeholder = placeholder;
  box.classList.toggle('is-busy', busy);
  const warn = state.hintKind === 'warn' && !!state.hint;
  box.classList.toggle('is-warn', warn);
  hint.textContent = state.hint || '';
  hint.className = 'composer-hint' + (warn ? ' is-warn' : '');
  syncSendButton();
}

function renderAll() {
  syncPhase();
  syncWorldSize();
  renderNodes();
  renderVersions();
  renderPlatforms();
  renderEdges();
  renderTopbar();
  renderTeam();
  renderChat();
  renderComposerChrome();
}

/* ── 05 · living flow: intake → growth → QA → adoption → distribution ─ */
function setHint(text, kind) {
  state.hint = text || '';
  state.hintKind = kind || 'info';
  renderComposerChrome();
  if (state.hintKind === 'warn' && state.hint) {
    const box = $('composerBox');
    if (box) { box.classList.remove('is-warn'); void box.offsetWidth; box.classList.add('is-warn'); }
  }
}
function chooseBase(n) {
  const v = getVersion(n);
  if (!v || v.status !== 'ready') return;
  if (state.busyGenerate) return;
  state.baseVersion = n;
  state.hint = EMPTY_HINT; state.hintKind = 'info';
  ensureChatOpen();
  renderVersions();
  renderComposerChrome();
  const ta = $('composerInput');
  if (ta) {
    ta.focus({ preventScroll: false });
    try { const end = ta.value.length; ta.setSelectionRange(end, end); } catch (_) { /* non-fatal */ }
  }
}
function clearBaseChoice() {
  if (state.baseVersion == null) return;
  state.baseVersion = null;
  if (state.hint === EMPTY_HINT) { state.hint = ''; state.hintKind = 'info'; }
  renderVersions();
  renderComposerChrome();
  const ta = $('composerInput');
  if (ta) ta.focus({ preventScroll: false });
}

/* ── early live supplements: patch the real canvas DOM synchronously ── */
function handleLiveSupplement(text) {
  const epoch = state.epoch;
  const hit = detectTargets(text);
  const patch = { id: 'patch-' + (++state.patchSeq), text, targets: hit.targets.slice(), generic: hit.generic, at: Date.now() };
  state.livePatches.push(patch);
  addUserMessage(text, '实时补充', 'live');
  const single = !hit.generic && hit.targets.length === 1 ? hit.targets[0] : null;
  const speakerKey = single || 'team';
  const info = BOT_INFO[speakerKey];
  const typingKey = 'ack-' + patch.id;
  state.typing.set(typingKey, { name: info.name, ch: info.ch, tone: info.tone, verb: single ? '正在确认并原位修订节点' : '正在确认并同步全部后续节点' });
  renderAll();
  (async () => {
    if (!(await wait(560, epoch))) return;
    if (state.epoch !== epoch) return;
    state.typing.delete(typingKey);
    let reply;
    if (hit.generic) {
      reply = '收到实时补充：“' + text + '”。已纳入需求基线，不重开流程；策略策划、脚本编导、视觉设计、配音旁白都会按这条补充增量更新，后续样片会直接体现。';
    } else {
      const names = hit.targets.map(k => TARGET_LABELS[k] || k).join('、');
      const labels = hit.targets.map(k => { const r = ROLE_RULES.find(x => x.key === k); return r ? r.label : k; }).join(' / ');
      reply = '收到实时补充：“' + text + '”。已同步' + names + '（' + labels + '），相关节点已原位修订；不重开流程，不打断当前生产，后续样片会直接体现。';
    }
    const v1 = getVersion(1);
    if (v1 && v1.status === 'ready' && v1.patchesAbsorbed && v1.patchesAbsorbed.includes(patch.id)) {
      reply += ' 这条补充已经写入 v1 的生成描述。';
    }
    addBotMessage(speakerKey, reply);
    renderChat();
    renderComposerChrome();
  })();
}

/* ── grow a brand-new version from a chosen base, never overwrite ───── */
function startNewVersion(text, options) {
  options = options || {};
  if (state.busyGenerate) return false;
  const latest = latestReadyVersion();
  if (!latest) return false;
  let baseN = state.baseVersion != null ? state.baseVersion : (state.selectedVersion != null ? state.selectedVersion : latest.n);
  let baseV = getVersion(baseN);
  if (!baseV || baseV.status !== 'ready') { baseV = latest; baseN = latest.n; }
  const epoch = state.epoch;
  const n = maxVersionNumber() + 1;
  const look = pickLook(text, n);
  const v = {
    n, status: 'generating', lookId: look.lookId, name: look.styleName, note: text, instruction: text,
    parent: baseN, autoReviewed: false, autoHeld: false, score: null, patchesAbsorbed: [], createdAt: Date.now(),
    primaryArt: options.primaryArt || null,
    visualOverrides: options.visualOverrides ? Object.assign({}, options.visualOverrides) : snapshotVisualStyles(),
    originVisualDesignId: options.originVisualDesignId || null,
    originVisual: options.origin === 'visual' ? { frame: options.frame, designId: options.originVisualDesignId, designName: options.designName || '' } : null
  };
  state.versions.push(v);
  state.busyGenerate = true;
  state.baseVersion = null;
  state.hint = ''; state.hintKind = 'info';
  state.production.engine = 'running';
  state.engineTask = { kind: 'generate', n };
  state.typing.set('generate', { name: '样片生成引擎', ch: '引', tone: 'blue', verb: '正在按你的描述合成 v' + n });
  addUserMessage(text, options.origin === 'visual' ? '视觉重设计 · 基于 v' + baseN + ' 生成新版' : '基于 v' + baseN + ' · 再生成新版', options.origin === 'visual' ? 'visual' : 'version');
  renderAll();
  onWorldGrew(n);
  (async () => {
    if (!(await wait(2700, epoch))) return;
    if (state.epoch !== epoch) return;
    state.typing.delete('generate');
    v.status = 'ready';
    v.readyAt = Date.now();
    state.busyGenerate = false;
    if (state.engineTask && state.engineTask.kind === 'generate' && state.engineTask.n === n) state.engineTask = { kind: 'idle', n: null };
    state.production.engine = 'done';
    if (v.originVisual) {
      const fi = FRAME_INFO[v.originVisual.frame];
      addBotMessage('engine', '新版 v' + n + '「' + look.styleName + '」已生成，基于 v' + baseN + '。生成描述：“' + text + '”已融入这张食帖的画面、字幕与节奏；「' + (fi ? fi.fullName : '视觉帧') + '」的新方案「' + (v.originVisual.designName || '新设计') + '」已用于新版海报，旧版素材与成片保持原样，随时可以回选对比。');
    } else {
      addBotMessage('engine', '新版 v' + n + '「' + look.styleName + '」已生成，基于 v' + baseN + '。生成描述：“' + text + '”已融入这张食帖的画面、字幕与节奏，之前的版本全部保留，随时可以回选。');
    }
    renderAll();
    if (state.policy === 'auto') {
      maybeAutoReview();
    } else {
      addBotMessage('auto', 'v' + n + ' 已就绪，当前是人工确认模式：只标记为「可用候选 · 待你选用」，不会自动切换母版或启动分发。你点 v' + n + ' 的「采用此版」后，我马上更新成片母版与 4 个平台投放包。');
      renderAll();
      if (!state.reviewBusy) syncPhase();
      renderTopbar();
      renderComposerChrome();
    }
    drainVisualQueue();
  })();
  return true;
}

/* ── authorized QA bot: local preset scoring + automatic adoption ───── */
function maybeAutoReview() {
  if (!state || state.policy !== 'auto' || state.reviewBusy) return;
  const latest = latestReadyVersion();
  if (!latest) return;
  if (latest.autoReviewed || latest.autoHeld) return;
  void runAutoReview(latest.n);
}
async function runAutoReview(n) {
  const epoch = state.epoch;
  const v = getVersion(n);
  if (!v || v.status !== 'ready' || v.autoReviewed || v.autoHeld) return;
  if (state.policy !== 'auto' || state.reviewBusy) return;
  const token = ++state.reviewToken;
  const pickAtStart = state.pickSeq;
  state.reviewBusy = true; state.reviewingN = n;
  state.typing.set('qa', { name: '质检审片 Bot', ch: '盾', tone: 'qa', verb: '正在对照最初需求与实时补充逐项核对' });
  renderAll();
  if (!(await wait(1100, epoch))) return;
  if (state.epoch !== epoch || token !== state.reviewToken || state.policy !== 'auto' || state.pickSeq !== pickAtStart) return;
  state.typing.delete('qa');
  const score = 86 + ((n * 5 + v.instruction.length) % 11);
  const note = '符合最初需求' + (state.livePatches.length ? '与 ' + state.livePatches.length + ' 条实时补充' : '') + ' · 时长、钩子、食欲、卖点与本次描述逐项核对';
  v.score = score; v.qaNote = note;
  addQaMessage(n, score, note);
  renderChat();
  if (!(await wait(260, epoch))) return;
  if (state.epoch !== epoch || token !== state.reviewToken || state.policy !== 'auto' || state.pickSeq !== pickAtStart) return;
  state.reviewBusy = false; state.reviewingN = null; state.typing.delete('qa');
  v.autoReviewed = true;
  if (state.selectedVersion === n) {
    renderAll();
  } else {
    applyAdoption(n, 'auto');
  }
  maybeAutoReview();
}
function cancelReview(reason) {
  if (!state || !state.reviewBusy) return null;
  const v = getVersion(state.reviewingN);
  state.reviewToken++;
  state.reviewBusy = false;
  state.typing.delete('qa');
  state.reviewingN = null;
  if (v) {
    if (reason === 'manual-pick') v.autoHeld = true;
    else if (reason === 'policy-manual') v.autoHeld = false;
  }
  return v;
}

function adoptManual(n) {
  const v = getVersion(n);
  if (!v || v.status !== 'ready') return;
  if (state.reviewBusy) cancelReview('manual-pick');
  if (state.selectedVersion === n) { renderAll(); return; }
  state.pickSeq++;
  applyAdoption(n, 'manual');
}

function ripplePlatforms(epoch, rippleSeq) {
  setTimeout(() => {
    if (!state || state.epoch !== epoch || state.rippleSeq !== rippleSeq) return;
    state.platforms.forEach(p => { p.ripple = false; });
    renderPlatforms();
    renderEdges();
  }, 840);
}
function applyAdoption(n, source) {
  const v = getVersion(n);
  if (!v || v.status !== 'ready') return;
  const prev = state.selectedVersion;
  if (prev === n) return;
  const epoch = state.epoch;
  const hadPlatforms = state.platforms.length > 0;
  const wasAllDone = hadPlatforms && state.platforms.every(p => p.status === 'done');
  state.selectedVersion = n;
  /* cancel any in-flight distribution from the previous master */
  state.distToken++;
  state.distBusy = false;
  state.typing.delete('auto');
  let text;
  if (!hadPlatforms) {
    state.platforms = createPlatforms(n);
    text = source === 'auto'
      ? '自动审核完成：已将当前采用版本切换为 v' + n + '「' + v.name + '」，成片母版已就绪，开始为 4 个平台自动生成投放包（本地模拟）。'
      : '已将当前采用版本切换为 v' + n + '「' + v.name + '」，成片母版已就绪，开始为抖音、小红书、视频号、快手生成投放包（本地模拟）。';
    addAutoMessage(text);
    startDistribution();
    renderAll();
  } else if (wasAllDone) {
    const rippleSeq = ++state.rippleSeq;
    state.platforms.forEach(p => { p.masterVersion = n; p.ripple = true; });
    text = source === 'auto'
      ? '自动审核完成：已将当前采用版本切换为 v' + n + '「' + v.name + '」，成片母版与 4 个平台投放包已同步更新（本地模拟）。'
      : '已将当前采用版本切换为 v' + n + '，成片母版与 4 个平台投放包已同步更新（本地模拟）。';
    addAutoMessage(text);
    renderAll();
    ripplePlatforms(epoch, rippleSeq);
  } else {
    resetPlatformsForMaster(n);
    text = source === 'auto'
      ? '自动审核完成：已将当前采用版本切换为 v' + n + '「' + v.name + '」，成片母版与 4 个平台投放包已切换，正在按新母版同步更新（本地模拟）。'
      : '已将当前采用版本切换为 v' + n + '，成片母版与 4 个平台投放包已同步切换，正在按新母版更新（本地模拟）。';
    addAutoMessage(text);
    startDistribution();
    renderAll();
  }
}

/* ── distribution: four platforms adapt in parallel to the adopted master */
function startDistribution() {
  const epoch = state.epoch;
  const token = ++state.distToken;
  state.distToken = token;
  state.distBusy = true;
  state.typing.set('auto', { name: 'MengBot 自动化', ch: 'M', tone: 'auto', verb: '正在并行适配 4 个平台并生成投放包' });
  const plats = state.platforms.slice();
  Promise.all(plats.map(p => runPlatform(p, token, epoch))).then(() => {
    if (!state || state.epoch !== epoch || token !== state.distToken) return;
    if (!state.platforms.length || !state.platforms.every(p => p.status === 'done')) return;
    state.distBusy = false;
    state.typing.delete('auto');
    const master = state.selectedVersion;
    addAutoMessage('全流程完成 · v' + master + ' 已就绪，4/4 平台投放包已生成并同步（本地模拟）。之后可以继续点「＋ 新版」迭代，或回选任意旧版；画布和历史都为你保留。');
    renderAll();
  });
}
async function runPlatform(p, token, epoch) {
  const alive = () => !!state && state.epoch === epoch && state.distToken === token && p.masterVersion === state.selectedVersion;
  if (!(await wait(320 + p.offset, epoch)) || !alive()) return;
  p.status = 'adapting'; p.title = ''; p.body = ''; p.tags = []; p.tagsDone = false;
  renderPlatforms(); renderEdges();
  if (!(await wait(540, epoch)) || !alive()) return;
  p.status = 'title'; renderPlatforms();
  for (const ch of Array.from(p.titleFull)) {
    if (!(await wait(25, epoch)) || !alive()) return;
    p.title += ch; updatePlatformText(p, 'title');
  }
  if (!(await wait(150, epoch)) || !alive()) return;
  p.status = 'body'; renderPlatforms();
  for (const ch of Array.from(p.bodyFull)) {
    if (!(await wait(21, epoch)) || !alive()) return;
    p.body += ch; updatePlatformText(p, 'body');
  }
  if (!(await wait(150, epoch)) || !alive()) return;
  p.status = 'tags'; p.tags = []; p.tagsDone = false; renderPlatforms();
  for (let i = 0; i < p.tagsFull.length; i++) {
    if (!(await wait(112, epoch)) || !alive()) return;
    p.tags.push(p.tagsFull[i]);
    p.tagsDone = i === p.tagsFull.length - 1;
    renderPlatforms();
  }
  if (!(await wait(150, epoch)) || !alive()) return;
  p.status = 'delivering'; renderPlatforms(); renderEdges();
  if (!(await wait(840, epoch)) || !alive()) return;
  p.status = 'done';
  p.title = p.titleFull; p.body = p.bodyFull; p.tags = p.tagsFull.slice(); p.tagsDone = true; p.doneAt = Date.now();
  renderPlatforms(); renderEdges();
}

/* ── scripted first act: demand → team → four producers → engine → v1 ─ */
function beginProducer(key, ms, text, verb) {
  const epoch = state.epoch;
  const info = BOT_INFO[key];
  state.production[key] = 'running';
  state.typing.set('prod-' + key, { name: info.name, ch: info.ch, tone: info.tone, verb });
  renderAll();
  return (async () => {
    if (!(await wait(ms, epoch))) return false;
    if (state.epoch !== epoch) return false;
    state.typing.delete('prod-' + key);
    state.production[key] = 'done';
    addBotMessage(key, text);
    renderAll();
    return true;
  })();
}
function finalizeFirstVersion() {
  const patches = state.livePatches.slice();
  const look = LOOKS.direct;
  const absorbedTexts = patches.map(p => '“' + p.text + '”').join('、');
  const redesignFrame = state.visual.lastAppliedFrame;
  const redesignName = state.visual.lastAppliedName || '';
  const redesignPhrase = redesignFrame ? '已纳入' + FRAME_INFO[redesignFrame].short + '重设计“' + redesignName + '”' : '';
  let note;
  if (patches.length) note = '初始样片 · ' + (redesignPhrase ? redesignPhrase + ' · ' : '') + '已吸收 ' + patches.length + ' 条实时补充：' + absorbedTexts;
  else if (redesignPhrase) note = '初始样片 · ' + redesignPhrase + ' · 按已确认需求生成';
  else note = '初始样片 · 按已确认需求生成';
  const v1 = {
    n: 1, status: 'ready', lookId: 'direct', name: look.styleName, note, instruction: '', parent: null,
    autoReviewed: false, autoHeld: false, score: null, patchesAbsorbed: patches.map(p => p.id), createdAt: Date.now(),
    primaryArt: redesignFrame || null, visualOverrides: snapshotVisualStyles(), originVisualDesignId: null
  };
  state.versions.push(v1);
  state.engineTask = { kind: 'idle', n: null };
  state.production.engine = 'done';
  let msg = '样片 v1「' + look.styleName + '」已生成，追加在画布下方的版本流里。';
  if (redesignFrame) msg += '已纳入「' + FRAME_INFO[redesignFrame].fullName + '」的新设计「' + redesignName + '」，v1 海报会直接使用它，其它两帧保持原样。';
  if (patches.length) msg += '已吸收 ' + patches.length + ' 条实时补充：' + absorbedTexts + '，都写进了 v1 的生成描述。';
  msg += '点缩略图可以模拟播放；v1 会一直保留。之后点它的「＋ 新版」，或直接在这里描述想保留和改变的地方，我会继续出新版。';
  addBotMessage('engine', msg);
  renderAll();
  onWorldGrew(1);
  if (state.policy === 'auto') {
    maybeAutoReview();
  } else {
    addBotMessage('auto', '样片 v1 已就绪。当前是人工确认模式：v1 只标记为「可用候选 · 待你选用」，不会自动切换母版，也不会自动启动分发。你在版本卡点「采用此版」后，我马上并行推进 4 个平台。');
    renderAll();
  }
}
async function initialFlow() {
  const epoch = state.epoch;
  state.started = true;
  syncPhase();
  if (!(await wait(180, epoch))) return;
  addUserMessage(DEMAND_TEXT);
  state.production.demand = 'running';
  renderAll();
  if (!(await wait(260, epoch))) return;
  state.production.demand = 'done';
  state.typing.set('team', { name: '内容增长组', ch: '组', tone: 'team', verb: '正在阅读需求并分工' });
  renderAll();
  if (!(await wait(820, epoch))) return;
  state.typing.delete('team');
  addBotMessage('team', TEAM_INTRO, { division: true });
  renderAll();
  if (!(await beginProducer('strategy', 1250, PRODUCER_MESSAGES.strategy, '正在拆解卖点与目标人群'))) return;
  if (!(await beginProducer('script', 1400, PRODUCER_MESSAGES.script, '正在编排 15 秒口播与三镜分镜'))) return;
  const visualJob = beginProducer('visual', 1750, PRODUCER_MESSAGES.visual, '正在绘制三联原创食帖');
  const voiceJob = beginProducer('voice', 1220, PRODUCER_MESSAGES.voice, '正在调节口播语速与重音');
  const donePair = await Promise.all([visualJob, voiceJob]);
  if (!donePair[0] || !donePair[1]) return;
  if (!(await wait(120, epoch))) return;
  state.production.engine = 'running';
  state.engineTask = { kind: 'initial', n: 1 };
  state.typing.set('engine', { name: '样片生成引擎', ch: '引', tone: 'blue', verb: '正在合成 v1 样片' });
  renderAll();
  if (!(await wait(1850, epoch))) return;
  state.typing.delete('engine');
  finalizeFirstVersion();
}

/* ── 06 · camera: pan / zoom / fit / gentle auto-follow ─────────────── */
function viewportSize() {
  const vp = $('viewport');
  return { vw: vp ? vp.clientWidth : 1328, vh: vp ? vp.clientHeight : 1022 };
}
function prefersReducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
}
function applyCamera() {
  if (!state) return;
  const cam = state.camera, world = $('world');
  if (world) world.style.transform = 'translate(' + cam.tx.toFixed(2) + 'px,' + cam.ty.toFixed(2) + 'px) scale(' + cam.scale.toFixed(4) + ')';
  const label = $('zoomLabel');
  if (label) label.textContent = Math.round(cam.scale * 100) + '%';
}
function cancelCameraTween() {
  if (cameraRaf) { cancelAnimationFrame(cameraRaf); cameraRaf = 0; }
}
function animateCameraTo(target, animated) {
  cancelCameraTween();
  const cam = state.camera;
  if (!animated || prefersReducedMotion()) {
    cam.scale = target.scale; cam.tx = target.tx; cam.ty = target.ty;
    applyCamera();
    return;
  }
  const from = { scale: cam.scale, tx: cam.tx, ty: cam.ty };
  const epoch = state.epoch;
  const start = performance.now();
  const duration = target.duration || 560;
  const ease = t => 1 - Math.pow(1 - t, 3);
  const step = now => {
    if (!state || state.epoch !== epoch) { cameraRaf = 0; return; }
    const k = Math.min(1, (now - start) / duration);
    const e = ease(k);
    cam.scale = from.scale + (target.scale - from.scale) * e;
    cam.tx = from.tx + (target.tx - from.tx) * e;
    cam.ty = from.ty + (target.ty - from.ty) * e;
    applyCamera();
    if (k < 1) cameraRaf = requestAnimationFrame(step);
    else { cameraRaf = 0; cam.scale = target.scale; cam.tx = target.tx; cam.ty = target.ty; applyCamera(); }
  };
  cameraRaf = requestAnimationFrame(step);
}
function computeFitTarget() {
  const { vw, vh } = viewportSize();
  const W = state.worldW, H = state.worldH;
  const padX = 8, padY = 8;
  let scale = Math.min((vw - padX * 2) / W, (vh - padY * 2) / H);
  scale = clamp(scale, 0.60, 1.08);
  let tx = (vw - W * scale) / 2;
  let ty = (vh - H * scale) / 2;
  if (ty < 6) ty = 6;
  if (W * scale > vw - 10) tx = 8;
  return { scale, tx, ty };
}
function fitCamera(opts) {
  opts = opts || {};
  if (!state) return;
  const target = computeFitTarget();
  const { vw } = viewportSize();
  /* once the stream is wider than the viewport at the readable floor,
     keep the newest appended card in view by gently aligning to the right */
  if (opts.alignNewest && state.worldW * target.scale > vw - 12 && state.versions.length) {
    target.tx = vw - 16 - state.worldW * target.scale;
    if (target.tx > 8) target.tx = 8;
  }
  state.camera.userMoved = false;
  animateCameraTo(target, opts.animated !== false);
}
function ensureCardVisible(n) {
  if (!state) return;
  const { vw, vh } = viewportSize();
  const cam = state.camera;
  const left = cardX(n) * cam.scale + cam.tx;
  const right = left + LAYOUT.cardW * cam.scale;
  const top = LAYOUT.verTop * cam.scale + cam.ty;
  const bottom = top + LAYOUT.cardH * cam.scale;
  let dx = 0, dy = 0;
  if (left < 14) dx = 14 - left;
  else if (right > vw - 14) dx = (vw - 14) - right;
  if (bottom > vh - 52) dy = (vh - 52) - bottom;
  else if (top < 48) dy = 48 - top;
  if (!dx && !dy) return;
  animateCameraTo({ scale: cam.scale, tx: cam.tx + dx, ty: cam.ty + dy, duration: 380 }, true);
}
function onWorldGrew(n) {
  if (!state) return;
  if (!state.camera.userMoved) fitCamera({ animated: true, alignNewest: true });
  else ensureCardVisible(n);
}
function zoomAt(clientX, clientY, factor) {
  if (!state) return;
  const vp = $('viewport'); if (!vp) return;
  cancelCameraTween();
  const rect = vp.getBoundingClientRect();
  const mx = clientX - rect.left, my = clientY - rect.top;
  const cam = state.camera;
  const s0 = cam.scale;
  const s1 = clamp(s0 * factor, 0.42, 1.75);
  if (Math.abs(s1 - s0) < 0.0005) return;
  const wx = (mx - cam.tx) / s0, wy = (my - cam.ty) / s0;
  cam.scale = s1;
  cam.tx = mx - wx * s1;
  cam.ty = my - wy * s1;
  cam.userMoved = true;
  applyCamera();
}
function zoomFromCenter(factor) {
  const vp = $('viewport'); if (!vp || !state) return;
  const rect = vp.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
}
function bindCamera() {
  const vp = $('viewport'); if (!vp) return;
  vp.addEventListener('wheel', e => {
    if (!state) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : 1;
    const dy = clamp(e.deltaY * unit, -240, 240);
    const factor = Math.exp(-dy * (e.ctrlKey ? 0.006 : 0.00135));
    zoomAt(e.clientX, e.clientY, factor);
  }, { passive: false });
  vp.addEventListener('pointerdown', e => {
    if (!state) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest('button,a,input,textarea,select,[role="button"],.cam-hud,.chat-fab,#prodLayer .node')) return;
    cancelCameraTween();
    dragCtx = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: state.camera.tx, ty: state.camera.ty, moved: false };
    try { vp.setPointerCapture(e.pointerId); } catch (_) { /* optional capture */ }
  });
  vp.addEventListener('pointermove', e => {
    if (!dragCtx || e.pointerId !== dragCtx.id || !state) return;
    const dx = e.clientX - dragCtx.x, dy = e.clientY - dragCtx.y;
    if (!dragCtx.moved && Math.hypot(dx, dy) > 4) { dragCtx.moved = true; vp.classList.add('is-panning'); }
    if (dragCtx.moved) {
      state.camera.tx = dragCtx.tx + dx;
      state.camera.ty = dragCtx.ty + dy;
      state.camera.userMoved = true;
      applyCamera();
    }
  });
  const endDrag = e => {
    if (!dragCtx) return;
    if (e && e.pointerId !== undefined && e.pointerId !== dragCtx.id) return;
    dragCtx = null;
    vp.classList.remove('is-panning');
  };
  vp.addEventListener('pointerup', endDrag);
  vp.addEventListener('pointercancel', endDrag);
  vp.addEventListener('lostpointercapture', endDrag);
  const zoomIn = $('zoomIn'), zoomOut = $('zoomOut'), fitBtn = $('fitBtn');
  if (zoomIn) zoomIn.addEventListener('click', () => { zoomFromCenter(1.16); });
  if (zoomOut) zoomOut.addEventListener('click', () => { zoomFromCenter(1 / 1.16); });
  if (fitBtn) fitBtn.addEventListener('click', () => { if (state) fitCamera({ animated: true, alignNewest: true }); });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
    if (!state) return;
    if (!state.camera.userMoved) {
      const target = computeFitTarget();
      cancelCameraTween();
      state.camera.scale = target.scale; state.camera.tx = target.tx; state.camera.ty = target.ty;
      applyCamera();
    }
  }) : null;
  if (ro) ro.observe(vp);
  window.addEventListener('resize', () => {
    if (!state || state.camera.userMoved) return;
    const target = computeFitTarget();
    cancelCameraTween();
    state.camera.scale = target.scale; state.camera.tx = target.tx; state.camera.ty = target.ty;
    applyCamera();
  });
}

/* ── 07 · read-only simulated player for every candidate ────────────── */
const PLAYER_DURATION = 15;
function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function makeSegments(count) {
  if (count >= 4) return [[0, 3], [3, 7], [7, 11], [11, 15]];
  if (count === 2) return [[0, 4], [4, 15]];
  return [[0, 3], [3, 9], [9, 15]];
}
function playerScene(p) {
  let idx = 0;
  for (let i = 0; i < p.segments.length; i++) { if (p.t >= p.segments[i][0]) idx = i; }
  if (p.t >= PLAYER_DURATION) idx = p.segments.length - 1;
  return { idx, seg: p.segments[idx], total: p.segments.length };
}
function updatePlayerDom() {
  const p = state && state.player; if (!p) return;
  const poster = $('playerPoster'), fill = $('playerFill'), now = $('playerNow'), track = $('playerTrack');
  const toggle = $('playerToggle'), overlay = $('playerOverlayPlay'), tag = $('playerSceneTag'), text = $('playerSceneText');
  const ended = p.t >= PLAYER_DURATION - 0.0001;
  if (poster) poster.classList.toggle('is-playing', p.playing);
  if (fill) fill.style.width = (p.t / PLAYER_DURATION * 100).toFixed(2) + '%';
  if (now) now.textContent = fmtClock(p.t);
  if (track) track.setAttribute('aria-valuenow', p.t.toFixed(2));
  /* only touch icon nodes when the transport state changes: rebuilding them on
     every animation frame would replace the mousedown target mid-click */
  const uiState = p.playing ? 'playing' : (ended ? 'ended' : 'paused');
  if (p.lastUiState !== uiState) {
    p.lastUiState = uiState;
    const mainIcon = p.playing ? 'pause' : (ended ? 'rotate' : 'play');
    if (toggle) {
      toggle.innerHTML = icon(mainIcon, 16);
      toggle.setAttribute('aria-label', p.playing ? '暂停模拟播放' : (ended ? '重播模拟预览' : '播放模拟预览'));
      toggle.title = p.playing ? '暂停' : (ended ? '重播' : '播放');
    }
    if (overlay) {
      overlay.setAttribute('aria-label', p.playing ? '暂停模拟播放' : (ended ? '重播模拟预览' : '播放模拟预览'));
      const big = overlay.querySelector('.p-play-big');
      if (big) big.innerHTML = icon(p.playing ? 'pause' : (ended ? 'rotate' : 'play'), 26);
    }
  }
  const sc = playerScene(p);
  const sceneTag = '镜头 ' + (sc.idx + 1) + '/' + sc.total + ' · ' + fmtClock(sc.seg[0]) + '–' + fmtClock(sc.seg[1]);
  if (tag && tag.textContent !== sceneTag) tag.textContent = sceneTag;
  if (text) { const cap = p.captions[sc.idx] || p.captions[p.captions.length - 1]; if (text.textContent !== cap) text.textContent = cap; }
}
function playerTick(ts) {
  const p = state && state.player;
  if (!p || !p.playing) return;
  if (!p.last) p.last = ts;
  const dt = Math.min(0.12, Math.max(0, (ts - p.last) / 1000));
  p.last = ts;
  p.t = Math.min(PLAYER_DURATION, p.t + dt);
  updatePlayerDom();
  if (p.t >= PLAYER_DURATION) { p.playing = false; p.raf = 0; updatePlayerDom(); return; }
  p.raf = requestAnimationFrame(playerTick);
}
function togglePlayer() {
  const p = state && state.player; if (!p) return;
  if (p.t >= PLAYER_DURATION) p.t = 0;
  p.playing = !p.playing;
  if (p.raf) { cancelAnimationFrame(p.raf); p.raf = 0; }
  if (p.playing) { p.last = 0; p.raf = requestAnimationFrame(playerTick); }
  updatePlayerDom();
}
function closePlayer(opts) {
  opts = opts || {};
  const p = state && state.player; if (!p) return;
  const n = p.n;
  if (p.raf) cancelAnimationFrame(p.raf);
  p.playing = false; p.raf = 0;
  state.player = null;
  const root = $('playerRoot');
  if (root) root.innerHTML = '';
  if (opts.restore !== false) {
    const target = document.querySelector('.vcard[data-version="' + n + '"] .v-poster') || $('viewport');
    if (target && target.focus) target.focus({ preventScroll: true });
  }
}
function openPlayer(n) {
  const v = getVersion(n);
  if (!v || v.status !== 'ready' || !state) return;
  if (state.player) closePlayer({ restore: false });
  const root = $('playerRoot'); if (!root) return;
  const look = lookOf(v);
  const seq = ++state.openSeq;
  const current = state.selectedVersion === n;
  const captions = look.series.slice();
  const segments = makeSegments(captions.length);
  const uid = 'pl-' + n + '-' + seq;
  const flag = look.flag ? '<span class="p-flag">' + esc(look.flag) + '</span>' : '';
  const artLetter = String(v.primaryArt || look.art).toUpperCase();
  const artStyle = (v.visualOverrides && v.visualOverrides[artLetter.toLowerCase()]) || 'original';
  const poster = '<div class="poster look-' + look.lookId + '">' + artWorkHtml(artLetter, uid, artStyle, false) + '<div class="poster-tint"></div>' + flag +
    '<div class="poster-copy"><span class="p-kicker">' + esc(look.kicker) + '</span><div class="p-lines">' + look.lines.map(l => '<span>' + esc(l) + '</span>').join('') + '</div><span class="p-sub">' + esc(look.sub) + '</span></div>' +
    '<button class="p-play-ov" id="playerOverlayPlay" type="button" aria-label="播放模拟预览" title="播放 / 暂停"><span class="p-play-big" aria-hidden="true">' + icon('play', 26) + '</span></button></div>';
  root.innerHTML = '<div class="player-backdrop" id="playerBackdrop"><div class="player" id="playerDialog" role="dialog" aria-modal="true" aria-labelledby="playerTitle" tabindex="-1">' +
    '<div class="player-head"><span class="ph-title" id="playerTitle"><b>v' + n + '</b>' + esc(look.styleName) + ' · ' + esc(look.title) + '</span><span class="ph-chip ' + (current ? 'is-current' : '') + '">' + (current ? '当前采用 · 成片母版' : '可用候选 · 只读预览') + '</span><button class="ph-close" id="playerClose" type="button" aria-label="关闭模拟播放器" title="关闭（Esc）">' + icon('x', 16) + '</button></div>' +
    '<div class="player-poster" id="playerPoster">' + poster + '</div>' +
    '<div class="player-bar"><button class="pbtn" id="playerToggle" type="button" aria-label="播放模拟预览" title="播放">' + icon('play', 16) + '</button><span class="ptime"><b id="playerNow">00:00</b> / 00:15</span><div class="p-track" id="playerTrack" role="progressbar" aria-label="模拟播放进度" aria-valuemin="0" aria-valuemax="15" aria-valuenow="0"><div class="p-fill" id="playerFill"></div><div class="p-marks" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div><span class="p-dur">15s 样片 · 模拟</span></div>' +
    '<div class="player-info"><span class="player-scene-tag" id="playerSceneTag">镜头 1/' + segments.length + ' · 00:00–' + fmtClock(segments[0][1]) + '</span><span class="player-scene-text" id="playerSceneText"></span></div>' +
    '<div class="player-note"><span><b>生成描述</b>　“' + esc(v.note) + '”</span><span>本地模拟播放 · 无真实视频文件</span></div>' +
    '</div></div>';
  state.player = { n, t: 0, playing: false, raf: 0, last: 0, seq, epoch: state.epoch, captions, segments };
  const backdrop = $('playerBackdrop'), toggle = $('playerToggle'), overlay = $('playerOverlayPlay'), close = $('playerClose');
  if (backdrop) backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) closePlayer(); });
  if (toggle) toggle.addEventListener('click', togglePlayer);
  if (overlay) overlay.addEventListener('click', togglePlayer);
  if (close) close.addEventListener('click', () => closePlayer());
  root.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePlayer(); return; }
    if (e.key === 'Tab') {
      const focusables = Array.from(root.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])')).filter(el => el instanceof HTMLElement && !el.disabled && el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === $('playerDialog'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  updatePlayerDom();
  if (close) close.focus({ preventScroll: true });
}

/* ── 09 · production-node layout: true drag, snap, live edges, restore ── */
let nodeDrag = null;
let nodeRenderDeferred = false;
const NODE_SIZES = {
  demand: { w: 292, h: 384 }, strategy: { w: 266, h: 154 }, script: { w: 266, h: 214 },
  visual: { w: 328, h: 236 }, voice: { w: 328, h: 132 }, engine: { w: 354, h: 384 }
};
const NODE_LABELS = { demand: '需求简报', strategy: '策略策划 Bot', script: '脚本编导 Bot', visual: '视觉设计 Bot', voice: '配音旁白 Bot', engine: '样片生成引擎' };

function nodePosStyle(key) {
  const p = state.nodePos[key];
  return 'left:' + p.x + 'px;top:' + p.y + 'px;';
}
function getNodeRect(key) {
  const p = state.nodePos[key], s = NODE_SIZES[key];
  return { x: p.x, y: p.y, w: s.w, h: s.h, cx: p.x + s.w / 2, cy: p.y + s.h / 2, right: p.x + s.w, bottom: p.y + s.h };
}
function isLayoutCustomized() {
  if (!state || !state.nodePos) return false;
  return NODE_KEYS.some(k => Math.abs(state.nodePos[k].x - NODE_DEFAULT_POS[k].x) > 0.01 || Math.abs(state.nodePos[k].y - NODE_DEFAULT_POS[k].y) > 0.01);
}
function syncRestoreButton() {
  const btn = $('restoreLayoutBtn'); if (!btn || !state) return;
  const dirty = isLayoutCustomized();
  btn.disabled = !dirty;
  btn.title = dirty ? '还原上层六个节点的默认位置与连线（不清除版本、对话或母版）' : '当前已是默认布局';
  btn.setAttribute('aria-disabled', dirty ? 'false' : 'true');
}
function setDragGuides(on, x, y) {
  const gx = $('dragGuideX'), gy = $('dragGuideY');
  if (!gx || !gy) return;
  gx.style.display = on ? 'block' : 'none';
  gy.style.display = on ? 'block' : 'none';
  if (on) { gx.style.left = x + 'px'; gy.style.top = y + 'px'; }
}
function cancelNodeDrag() {
  if (nodeDrag) {
    try { if (nodeDrag.node.hasPointerCapture && nodeDrag.node.hasPointerCapture(nodeDrag.pointerId)) nodeDrag.node.releasePointerCapture(nodeDrag.pointerId); } catch (_) { /* already released */ }
    nodeDrag.node.classList.remove('is-dragging');
    nodeDrag.node.style.willChange = '';
    nodeDrag = null;
  }
  const layer = $('prodLayer'); if (layer) layer.classList.remove('is-dragging');
  const vp = $('viewport'); if (vp) vp.classList.remove('is-node-dragging');
  setDragGuides(false, 0, 0);
  nodeRenderDeferred = false;
}
function restoreDefaultLayout() {
  if (!state) return;
  cancelNodeDrag();
  state.nodePos = createDefaultNodePositions();
  renderAll();
  renderToast('已还原上层节点布局 · 版本、对话与母版保持不变');
}

function onNodePointerDown(e) {
  if (!state || nodeDrag || studio) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const target = e.target;
  if (!target || !target.closest) return;
  /* real controls inside cards keep their native click / keyboard behaviour */
  if (target.closest('button, a, input, textarea, select, label, [role="button"], [contenteditable="true"]')) return;
  const node = target.closest('#prodLayer .node[data-node]');
  if (!node) return;
  const key = node.dataset.node;
  const pos = state.nodePos[key];
  if (!pos) return;
  cancelCameraTween();
  nodeDrag = {
    key, node, pointerId: e.pointerId, pointerType: e.pointerType || 'mouse',
    startX: e.clientX, startY: e.clientY, originX: pos.x, originY: pos.y,
    moved: false, snapped: true, scale: state.camera.scale || 1
  };
  try { node.setPointerCapture(e.pointerId); } catch (_) { /* older engines */ }
  if (e.pointerType === 'mouse') e.preventDefault();
}

function onNodePointerMove(e) {
  const d = nodeDrag;
  if (!d || !state || e.pointerId !== d.pointerId) return;
  const cdx = e.clientX - d.startX, cdy = e.clientY - d.startY;
  if (!d.moved) {
    if (Math.hypot(cdx, cdy) <= LAYOUT.dragThreshold) return;
    d.moved = true;
    d.node.classList.add('is-dragging');
    d.node.style.willChange = 'left, top';
    const layer = $('prodLayer'); if (layer) layer.classList.add('is-dragging');
    const vp = $('viewport'); if (vp) vp.classList.add('is-node-dragging');
    syncRestoreButton();
  }
  const size = NODE_SIZES[d.key];
  const rawDx = cdx / d.scale, rawDy = cdy / d.scale;
  const free = !!e.altKey;
  const step = LAYOUT.snapStep;
  const dx = free ? rawDx : Math.round(rawDx / step) * step;
  const dy = free ? rawDy : Math.round(rawDy / step) * step;
  const maxX = Math.max(0, state.worldW - size.w);
  const maxY = Math.max(LAYOUT.nodeMinY, LAYOUT.upperBottom - size.h);
  const nx = clamp(d.originX + dx, 0, maxX);
  const ny = clamp(d.originY + dy, LAYOUT.nodeMinY, maxY);
  d.snapped = !free;
  if (nx === state.nodePos[d.key].x && ny === state.nodePos[d.key].y) {
    if (free) setDragGuides(false, 0, 0);
    return;
  }
  state.nodePos[d.key].x = nx; state.nodePos[d.key].y = ny;
  d.node.style.left = nx + 'px'; d.node.style.top = ny + 'px';
  d.node.dataset.x = nx; d.node.dataset.y = ny;
  syncRestoreButton();
  /* every real edge is recomputed from live node rectangles on each move */
  renderEdges();
  setDragGuides(!free, nx, ny);
}

function onNodePointerEnd(e) {
  const d = nodeDrag;
  if (!d) return;
  if (e && e.pointerId !== undefined && e.pointerId !== d.pointerId) return;
  const key = d.key;
  const moved = d.moved && (state.nodePos[key].x !== d.originX || state.nodePos[key].y !== d.originY);
  try { if (d.node.hasPointerCapture && d.node.hasPointerCapture(d.pointerId)) d.node.releasePointerCapture(d.pointerId); } catch (_) { /* already released */ }
  d.node.classList.remove('is-dragging');
  d.node.style.willChange = '';
  nodeDrag = null;
  const layer = $('prodLayer'); if (layer) layer.classList.remove('is-dragging');
  const vp = $('viewport'); if (vp) vp.classList.remove('is-node-dragging');
  setDragGuides(false, 0, 0);
  const deferred = nodeRenderDeferred;
  nodeRenderDeferred = false;
  if (moved || deferred) {
    renderAll();
    if (moved) renderToast('已移动「' + NODE_LABELS[key] + '」· 连线已跟随 · 可在顶部还原布局');
  }
}

function bindNodeDrag() {
  const layer = $('prodLayer'); if (!layer) return;
  layer.addEventListener('pointerdown', onNodePointerDown);
  layer.addEventListener('pointermove', onNodePointerMove);
  layer.addEventListener('pointerup', onNodePointerEnd);
  layer.addEventListener('pointercancel', onNodePointerEnd);
  layer.addEventListener('lostpointercapture', onNodePointerEnd);
  layer.addEventListener('dragstart', e => { if (e.target.closest && e.target.closest('.node')) e.preventDefault(); });
  const btn = $('restoreLayoutBtn');
  if (btn) btn.addEventListener('click', restoreDefaultLayout);
  /* F = fit overview when not typing and no dialog owns the keyboard */
  document.addEventListener('keydown', e => {
    if (!state || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== 'f' && e.key !== 'F') return;
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (state.player || studio) return;
    e.preventDefault();
    fitCamera({ animated: true, alignNewest: true });
  });
  syncRestoreButton();
}

/* ── 10 · single-frame visual workbench: art variants, modal, apply queue ─ */
let studio = null;

function artWorkHtml(letter, uid, styleId, forceLayer) {
  const style = styleId || 'original';
  const raw = artFor(letter, uid);
  if (style === 'original' && !forceLayer) return raw;
  return '<div class="art-layer art-style style-' + esc(style) + '" data-art-style="' + esc(style) + '">' + raw + '</div>';
}
function getAppliedDesign(frame) {
  const hist = state.visual.histories[frame] || [];
  const id = state.visual.applied[frame];
  return hist.find(d => d.id === id) || hist[0] || makeOriginalDesign(frame);
}
function appliedStyleForFrame(frame) {
  const d = getAppliedDesign(frame);
  return d && d.styleId ? d.styleId : 'original';
}
function snapshotVisualStyles(explicit) {
  if (explicit) return Object.assign({}, explicit);
  const out = {};
  if (!state || !state.visual) return out;
  FRAME_ORDER.forEach(f => { const d = getAppliedDesign(f); if (d && d.styleId && d.styleId !== 'original') out[f] = d.styleId; });
  return out;
}
function getVisualSnapshot() {
  if (!state || !state.visual) return null;
  const applied = {}, histories = {};
  FRAME_ORDER.forEach(f => {
    const d = getAppliedDesign(f);
    applied[f] = { id: d.id, styleId: d.styleId, name: d.name, instruction: d.instruction || '', label: d.generated ? '新方案 · ' + d.name : '原案' };
    histories[f] = { count: state.visual.histories[f].length, designs: state.visual.histories[f].map(x => ({ id: x.id, styleId: x.styleId, name: x.name, instruction: x.instruction || '' })) };
  });
  return { applied, histories, seq: state.visual.seq, lastAppliedFrame: state.visual.lastAppliedFrame, lastAppliedDesignId: state.visual.lastAppliedDesignId, lastAppliedName: state.visual.lastAppliedName };
}
function visualAppliedNoteHtml() {
  if (!state || !state.visual || !state.visual.lastAppliedFrame) return '';
  const f = state.visual.lastAppliedFrame, info = FRAME_INFO[f];
  const id = state.visual.lastAppliedDesignId, name = state.visual.lastAppliedName;
  const versions = state.versions.filter(v => v.originVisualDesignId === id).sort((a, b) => b.n - a.n);
  const v = versions[0];
  let stateText;
  let title;
  if (v && v.status === 'generating') { stateText = '新版 v' + v.n + ' 生成中'; title = info.short + '已重设计 · 已应用，正在用于 v' + v.n + ' 的生成'; }
  else if (v && v.status === 'ready') {
    if (v.n === state.selectedVersion || v.autoReviewed) { stateText = '已用于 v' + v.n; title = info.short + '已重设计为「' + name + '」，已用于 v' + v.n + '；其它两帧与旧版保持原样'; }
    else if (state.policy === 'manual') { stateText = 'v' + v.n + ' 已生成 · 待你选用'; title = info.short + '已重设计为「' + name + '」，新方案已用于候选 v' + v.n + '，等待你采用'; }
    else { stateText = 'v' + v.n + ' 已生成 · 质检评估中'; title = info.short + '已重设计为「' + name + '」，新方案已用于候选 v' + v.n + '，质检审片 Bot 正在评估'; }
  }
  else if (state.visualQueue.some(j => j.designId === id)) { stateText = '排队生成中'; title = info.short + '已重设计为「' + name + '」，已加入新版生成队列'; }
  else if (!hasReadyCandidate()) { stateText = '已纳入首版'; title = info.short + '已重设计为「' + name + '」，首版样片 v1 会直接采用新视觉'; }
  else {
    const first = getVersion(1);
    const inFirst = first && first.status === 'ready' && first.primaryArt === f && first.visualOverrides && first.visualOverrides[f] === appliedStyleForFrame(f);
    if (inFirst) { stateText = '已纳入首版 v1'; title = info.short + '已重设计为「' + name + '」，已用于 v1；旧版素材不回溯'; }
    else { stateText = '新设计已应用'; title = info.short + '已重设计为「' + name + '」，仅更新当前视觉节点'; }
  }
  return '<div class="visual-redesign-note" role="status" title="' + esc(title) + '">' + icon('sparkles', 10) + '<span>' + esc(info.short + '已重设计 · ' + stateText + ' · ' + name) + '</span></div>';
}

/* ── choosing a visibly different direction for the next design ─────── */
function pickStudioStyle(text, existing, frameKey) {
  let best = { id: null, count: 0 };
  for (const rule of VISUAL_STYLE_RULES) {
    const hits = String(text).match(rule.re);
    const count = hits ? hits.length : 0;
    if (count > best.count) best = { id: rule.id, count };
  }
  const hasStyle = id => existing.some(d => d.styleId === id);
  let chosen = null;
  if (best.id && !hasStyle(best.id)) chosen = best.id;
  if (!chosen) {
    const start = Math.max(0, VISUAL_STYLE_ORDER.indexOf(best.id || VISUAL_STYLE_ORDER[0]));
    for (let i = 0; i < VISUAL_STYLE_ORDER.length; i++) {
      const id = VISUAL_STYLE_ORDER[(start + i) % VISUAL_STYLE_ORDER.length];
      if (!hasStyle(id)) { chosen = id; break; }
    }
  }
  if (!chosen) {
    const generatedCount = existing.filter(d => d.generated).length;
    const baseIdx = Math.max(0, VISUAL_STYLE_ORDER.indexOf(best.id || VISUAL_STYLE_ORDER[generatedCount % VISUAL_STYLE_ORDER.length]));
    chosen = VISUAL_STYLE_ORDER[(baseIdx + Math.floor(generatedCount / VISUAL_STYLE_ORDER.length)) % VISUAL_STYLE_ORDER.length];
  }
  return chosen;
}

/* ── modal open / render / interaction ──────────────────────────────── */
function studioFrameSession() { return studio ? studio.frames[studio.frame] : null; }
function studioViewed() {
  if (!studio) return null;
  const sf = studio.frames[studio.frame];
  return sf.designs.find(d => d.id === sf.viewedId) || sf.designs[0];
}
function studioApplyLabel() { return hasReadyCandidate() ? '应用并生成新版' : '应用到画布'; }
function canApplyStudio() {
  if (!state || !studio || studio.generating) return false;
  const d = studioViewed();
  if (!d) return false;
  return !!d.generated && d.styleId !== 'original' && d.id !== state.visual.applied[studio.frame];
}
function getStudioSnapshot() {
  if (!studio) return null;
  const d = studioViewed(), sf = studio.frames[studio.frame];
  return {
    open: true, frame: studio.frame, frameName: FRAME_INFO[studio.frame].fullName,
    generating: !!studio.generating, genFrame: studio.genFrame || null,
    viewedId: d.id, viewedStyleId: d.styleId, viewedName: d.name, viewedLabel: d.generated ? '新方案 · ' + d.name : '原案',
    instruction: d.instruction || '', draft: sf.draft || '',
    historyCounts: FRAME_ORDER.reduce((acc, f) => { acc[f] = studio.frames[f].designs.length; return acc; }, {}),
    canApply: canApplyStudio(), applyLabel: studioApplyLabel(), appliedId: state.visual.applied[studio.frame]
  };
}
function openStudio(frameKey) {
  if (!state || studio) return;
  if (!FRAME_ORDER.includes(frameKey)) frameKey = 'a';
  const frames = {};
  FRAME_ORDER.forEach(f => {
    frames[f] = { designs: state.visual.histories[f].map(d => Object.assign({}, d)), viewedId: state.visual.applied[f], draft: '' };
  });
  state.openSeq = (state.openSeq || 0) + 1;
  studio = { frame: frameKey, token: 0, generating: false, genFrame: null, genDraft: '', genMs: 1100, openedSeq: state.openSeq, frames, firstPaint: true };
  renderStudio('.studio-close');
}
function studioHtml() {
  const f = studio.frame, sf = studio.frames[f], info = FRAME_INFO[f];
  const viewed = studioViewed();
  const generating = !!(studio.generating && studio.genFrame === f);
  const uidBase = 'st-' + f + '-' + studio.openedSeq;
  const alreadyApplied = viewed.id === state.visual.applied[f];
  let viewLabel, viewClass;
  if (viewed.styleId === 'original') { viewLabel = '原案 · ' + info.role; viewClass = ''; }
  else if (alreadyApplied) { viewLabel = '已应用 · ' + viewed.name; viewClass = ' is-applied'; }
  else { viewLabel = '新方案 · ' + viewed.name; viewClass = ' is-new'; }
  const quote = viewed.generated && viewed.instruction ? '<div class="studio-art-quote" title="' + esc(viewed.instruction) + '">设计描述 · “' + esc(viewed.instruction) + '”</div>' : '';
  const genDraftShort = (() => { const t = studio.genDraft || ''; return t.length > 30 ? t.slice(0, 30) + '…' : t; })();
  const veil = generating ? '<div class="studio-veil" role="status" aria-live="polite"><div class="sv-orbit" aria-hidden="true">' + icon('sparkles', 20) + '</div><div class="sv-title">正在重新设计' + esc(info.short) + '…</div><div class="sv-sub">渲染新方案 · ' + esc(genDraftShort) + '</div><div class="sv-bar"><i style="--gen-ms:' + studio.genMs + 'ms"></i></div></div>' : '';
  const framesHtml = FRAME_ORDER.map(k => {
    const inf = FRAME_INFO[k];
    const selected = k === f;
    const d = selected ? viewed : getAppliedDesign(k);
    const st = d.styleId || 'original';
    const uid = uidBase + '-f' + k + '-' + d.id + '-' + st;
    let stateLabel;
    if (selected) stateLabel = generating ? '正在重新设计…' : (d.generated ? (d.id === state.visual.applied[k] ? '已应用 · ' + d.name : '正在编辑 · ' + d.name) : '正在编辑 · 原案');
    else stateLabel = '保持不变';
    return '<button type="button" class="studio-frame' + (selected ? ' is-selected' : '') + '" data-studio-act="frame" data-frame="' + k + '" aria-pressed="' + (selected ? 'true' : 'false') + '" aria-label="查看 ' + esc(inf.fullName) + (selected ? '，当前选中' : '，保持不变') + '">' +
      '<span class="sf-thumb">' + artWorkHtml(inf.letter, uid, st, true) + '</span>' +
      '<span class="sf-copy"><span class="sf-role">' + esc(inf.fullName) + '</span><span class="sf-state"><i aria-hidden="true"></i>' + esc(stateLabel) + '</span></span></button>';
  }).join('');
  const historyHtml = sf.designs.map(d => {
    const active = d.id === viewed.id, appliedNow = d.id === state.visual.applied[f];
    const dot = d.styleId === 'original' ? '#7d92ac' : (VISUAL_STYLES[d.styleId] ? VISUAL_STYLES[d.styleId].dot : '#7d92ac');
    const title = d.generated ? ('新方案 · ' + d.name + (d.instruction ? ' · ' + d.instruction : '')) : (info.originalName + ' · 原始设计');
    return '<button type="button" class="hist-chip' + (active ? ' is-viewed' : '') + '" data-studio-act="history" data-design="' + esc(d.id) + '" aria-pressed="' + (active ? 'true' : 'false') + '" title="' + esc(title) + '"><i class="hist-dot" style="background:' + dot + '"></i><span>' + esc(d.generated ? d.name : '原案') + '</span>' + (appliedNow ? '<span class="hist-badge">已应用</span>' : '') + '</button>';
  }).join('');
  const draft = sf.draft || '';
  const hasDraft = normalizeText(draft).length > 0;
  const canApply = canApplyStudio();
  const applyLabel = studioApplyLabel();
  const chipsHtml = VISUAL_CHIPS.map(c => {
    const style = VISUAL_STYLES[c.styleId];
    return '<button type="button" class="studio-chip" data-studio-act="chip" data-style="' + c.styleId + '" data-text="' + esc(c.text) + '" aria-pressed="' + (draft === c.text ? 'true' : 'false') + '"' + (generating ? ' disabled' : '') + ' title="点选填入描述，可继续改写"><i class="sc-dot" style="background:' + style.dot + ';color:' + style.dot + '"></i>' + esc(c.text) + '</button>';
  }).join('');
  const hintClass = generating ? '' : (!hasDraft ? ' is-warn' : ' is-ok');
  const hintText = generating ? '正在生成新方案，请稍候；可随时取消或切换帧。' : (!hasDraft ? '描述为必填：先写一句想怎么改，或点选下面的风格词。' : '已填写 ' + draft.length + ' 字 · 可继续自由改写。');
  let footText, footDot;
  if (generating) { footText = '正在重新设计' + info.short + '…'; footDot = 'is-busy'; }
  else if (canApply) { footText = '新方案已就绪 · 点「' + applyLabel + '」才会改动画布' + (hasReadyCandidate() ? '并生成新版' : '，纳入首版'); footDot = 'is-ready'; }
  else { footText = '仅预览比较 · 未应用的内容不会进入画布、版本或历史'; footDot = ''; }
  return '<div class="studio-backdrop"><section class="studio' + (generating ? ' is-generating' : '') + '" id="studioDialog" role="dialog" aria-modal="true" aria-labelledby="studioTitle" aria-describedby="studioSub" tabindex="-1" data-frame="' + f + '" data-generating="' + (generating ? 'true' : 'false') + '">' +
    '<header class="studio-head"><span class="studio-mark" aria-hidden="true">' + icon('sparkles', 18) + '</span><div class="studio-head-txt"><h2 id="studioTitle">视觉设计工作台</h2><p id="studioSub">选一帧，单独重新设计 · 其余两帧与旧版成片保持不变</p></div><span class="studio-head-badge">' + icon('layers', 11) + '本地模拟 · 单帧重设计</span><button class="studio-close" type="button" data-studio-act="close" aria-label="关闭视觉设计工作台" title="关闭（Esc）">' + icon('x', 16) + '</button></header>' +
    '<div class="studio-body">' +
      '<div class="studio-left">' +
        '<div class="studio-stage-head"><span class="studio-stage-title"><i aria-hidden="true"></i>' + (generating ? '正在重新设计' : '正在查看') + ' · ' + esc(info.fullName) + '</span><span class="studio-stage-note">' + icon('layers', 10) + '大图预览 · 16:9 原始画幅</span></div>' +
        '<div class="studio-art' + (generating ? ' is-generating' : '') + '" id="studioArt" aria-busy="' + (generating ? 'true' : 'false') + '">' + artWorkHtml(info.letter, uidBase + '-main-' + viewed.id + '-' + viewed.styleId, viewed.styleId, true) +
          '<div class="studio-art-top"><span class="sa-frame">' + esc(info.fullName) + '</span><span class="sa-ver' + viewClass + '" id="studioViewBadge">' + esc(viewLabel) + '</span></div>' + quote + veil +
        '</div>' +
        '<div class="studio-frames" role="group" aria-label="选择要查看或重新设计的帧">' + framesHtml + '</div>' +
        '<div class="studio-history"><span class="studio-history-label">本帧方案历史</span><div class="studio-history-list" role="group" aria-label="当前帧方案历史">' + historyHtml + '</div></div>' +
      '</div>' +
      '<aside class="studio-panel" aria-label="单独重新设计这一帧">' +
        '<div class="sp-head"><span class="sp-ico" aria-hidden="true">' + icon('edit', 14) + '</span><h3>单独重新设计这一帧</h3></div>' +
        '<div class="sp-scope">' + icon('info', 13) + '<span>只修改 <b>' + esc(info.fullName) + '</b>。另外两帧、旧版候选与已分发成片保持原样，不会回溯更改。</span></div>' +
        '<div class="sp-field"><label class="sp-label" for="studioTextarea"><span>设计描述（必填）</span><small id="studioCount">' + draft.length + ' / 160</small></label>' +
          '<textarea class="studio-textarea" id="studioTextarea" rows="3" maxlength="160" placeholder="' + esc(STUDIO_PLACEHOLDER) + '"' + (generating ? ' disabled' : '') + '>' + esc(draft) + '</textarea>' +
          '<div class="sp-hint' + hintClass + '" id="studioHint" role="status" aria-live="polite">' + esc(hintText) + '</div></div>' +
        '<div class="sp-chips-wrap"><span class="sp-label"><span>快捷风格 · 点选填入</span></span><div class="studio-chips">' + chipsHtml + '</div></div>' +
        '<button class="sp-primary" type="button" data-studio-act="generate"' + (generating || !hasDraft ? ' disabled' : '') + ' aria-label="重新设计当前选中的帧">✦ ' + (generating ? '正在重新设计…' : '重新设计这一帧') + '</button>' +
        '<div class="sp-local">' + icon('info', 11) + '<span>本地模拟重设计 · 不调用真实图像模型，方案可在此对比后再应用。</span></div>' +
      '</aside>' +
    '</div>' +
    '<footer class="studio-foot"><div class="studio-foot-status" id="studioFootStatus"><i class="sfoot-dot ' + footDot + '" aria-hidden="true"></i><span>' + esc(footText) + '</span></div><div class="studio-foot-actions"><button class="studio-btn" type="button" data-studio-act="cancel">取消</button><button class="studio-btn primary" type="button" data-studio-act="apply"' + (canApply ? '' : ' disabled') + ' title="' + (canApply ? '只把当前帧的新方案应用到画布' : '尚无可以应用的新方案') + '">' + esc(applyLabel) + '</button></div></footer>' +
    '</section></div>';
}
function renderStudio(focusSel) {
  const root = $('visualStudioRoot'); if (!root) return;
  if (!studio) { root.innerHTML = ''; return; }
  root.innerHTML = studioHtml();
  /* entrance animation belongs to opening only; in-place updates must not fade the whole dialog */
  if (studio.firstPaint) { studio.firstPaint = false; }
  else { const bd = root.querySelector('.studio-backdrop'); if (bd) bd.classList.add('is-settled'); }
  const dialog = root.querySelector('.studio');
  if (dialog && !dialog.contains(document.activeElement)) {
    const target = focusSel ? root.querySelector(focusSel) : null;
    if (target && !target.disabled) target.focus({ preventScroll: true });
    else { const c = root.querySelector('.studio-close'); if (c) c.focus({ preventScroll: true }); }
  } else if (focusSel) {
    const target = root.querySelector(focusSel);
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }
}
function updateStudioControls() {
  if (!studio) return;
  const root = $('visualStudioRoot'); if (!root) return;
  const sf = studio.frames[studio.frame];
  const generating = !!studio.generating;
  const draft = sf.draft || '';
  const hasDraft = normalizeText(draft).length > 0;
  const ta = root.querySelector('.studio-textarea');
  if (ta && ta.value !== draft) ta.value = draft;
  const count = root.querySelector('#studioCount'); if (count) count.textContent = draft.length + ' / 160';
  const hint = root.querySelector('#studioHint');
  if (hint) {
    hint.className = 'sp-hint' + (generating ? '' : (!hasDraft ? ' is-warn' : ' is-ok'));
    hint.textContent = generating ? '正在生成新方案，请稍候；可随时取消或切换帧。' : (!hasDraft ? '描述为必填：先写一句想怎么改，或点选下面的风格词。' : '已填写 ' + draft.length + ' 字 · 可继续自由改写。');
  }
  const genBtn = root.querySelector('.sp-primary');
  if (genBtn) {
    genBtn.disabled = generating || !hasDraft;
    genBtn.innerHTML = '✦ ' + (generating ? '正在重新设计…' : '重新设计这一帧');
  }
  root.querySelectorAll('.studio-chip').forEach(ch => ch.setAttribute('aria-pressed', ch.dataset.text === draft ? 'true' : 'false'));
  const applyBtn = root.querySelector('.studio-btn.primary');
  const canApply = canApplyStudio();
  if (applyBtn) { applyBtn.disabled = !canApply; applyBtn.title = canApply ? '只把当前帧的新方案应用到画布' : '尚无可以应用的新方案'; }
}
function cancelStudioGeneration() {
  if (!studio) return false;
  const was = !!studio.generating;
  studio.token++;
  studio.generating = false; studio.genFrame = null; studio.genDraft = '';
  return was;
}
function closeStudio(opts) {
  opts = opts || {};
  if (!studio) return;
  const st = studio, f = st.frame;
  st.token++; st.generating = false; st.genFrame = null;
  studio = null;
  const root = $('visualStudioRoot'); if (root) root.innerHTML = '';
  if (opts.restore !== false) {
    const target = document.querySelector('#prodLayer .visual-frame[data-frame="' + (opts.focusFrame || f) + '"]') || $('viewport');
    if (target && target.focus) target.focus({ preventScroll: true });
  }
}
function selectStudioFrame(f) {
  if (!studio || !FRAME_ORDER.includes(f)) return;
  if (f === studio.frame) return;
  const wasGen = cancelStudioGeneration();
  studio.frame = f;
  renderStudio('.studio-frame[data-frame="' + f + '"]');
  if (wasGen) renderToast('已切换帧 · 上一个未完成的重设计已取消');
}
function selectStudioHistory(id) {
  if (!studio) return;
  const sf = studio.frames[studio.frame];
  if (!sf.designs.some(d => d.id === id)) return;
  const wasGen = cancelStudioGeneration();
  sf.viewedId = id;
  renderStudio('.hist-chip.is-viewed');
  if (wasGen) renderToast('已取消进行中的重设计 · 预览已切换');
}
function startFrameRedesign() {
  if (!state || !studio || studio.generating) return false;
  const f = studio.frame, sf = studio.frames[f];
  const text = normalizeText(sf.draft);
  if (!text) { updateStudioControls(); return false; }
  const epoch = state.epoch;
  const owner = studio;
  const token = ++studio.token;
  const ms = Math.min(1380, Math.max(960, 1020 + ((text.length * 23) % 300)));
  studio.generating = true; studio.genFrame = f; studio.genDraft = text; studio.genMs = ms;
  sf.draft = text;
  renderStudio('.studio-close');
  setTimeout(() => {
    if (!state || state.epoch !== epoch || studio !== owner || studio.token !== token || !studio.generating || studio.genFrame !== f) return;
    const session = studio.frames[f];
    const styleId = pickStudioStyle(text, session.designs, f);
    const style = VISUAL_STYLES[styleId];
    const used = session.designs.filter(d => d.styleId === styleId).length;
    const name = used === 0 ? style.name : style.name + ' · 精修' + (used + 1) + '稿';
    state.visual.seq++;
    const design = { id: 'design-' + state.visual.seq, frame: f, styleId, name, shortName: style.name, instruction: text, generated: true, at: Date.now() };
    session.designs.push(design);
    session.viewedId = design.id;
    studio.generating = false; studio.genFrame = null; studio.genDraft = '';
    renderStudio(canApplyStudio() ? '.studio-btn.primary' : '.sp-primary');
    renderToast('新方案「' + name + '」已生成 · 仅预览，应用到画布后才会生效');
  }, ms);
  return true;
}
function applyStudioDesign() {
  if (!state || !studio || !canApplyStudio()) return;
  const st = studio, f = st.frame, info = FRAME_INFO[f], sf = st.frames[f];
  const design = sf.designs.find(d => d.id === sf.viewedId);
  if (!design) return;
  const hadCandidates = hasReadyCandidate();
  /* commit only the selected frame's session history; other frames' drafts are discarded */
  state.visual.histories[f] = sf.designs.map(d => Object.assign({}, d));
  state.visual.applied[f] = design.id;
  state.visual.lastAppliedFrame = f;
  state.visual.lastAppliedDesignId = design.id;
  state.visual.lastAppliedName = design.name;
  state.openSeq = (state.openSeq || 0) + 1;
  const description = '视觉重设计 · ' + info.short + '：' + normalizeText(design.instruction);
  const options = { origin: 'visual', frame: f, designName: design.name, originVisualDesignId: design.id, primaryArt: f, visualOverrides: snapshotVisualStyles() };
  let willQueue = false;
  if (hadCandidates) {
    willQueue = state.busyGenerate || state.visualQueue.length > 0;
    state.visualQueue.push({ frame: f, designId: design.id, designName: design.name, instruction: normalizeText(design.instruction), description, options });
  }
  st.token++; st.generating = false; studio = null;
  const root = $('visualStudioRoot'); if (root) root.innerHTML = '';
  if (hadCandidates) {
    if (willQueue) addBotMessage('visual', '已把「' + info.fullName + '」的新方案「' + design.name + '」应用到视觉节点，只改这一帧，其它两帧与旧版成片保持原样。本次重设计已加入队列，会在当前版本完成后自动生成新版，不会丢失。');
    else addBotMessage('visual', '已把「' + info.fullName + '」重新设计为「' + design.name + '」并应用到视觉节点，只改这一帧，其它两帧与旧版成片保持原样。接下来按本次重设计描述生成新版；旧版海报与已分发素材不会回溯改变。');
  } else {
    addBotMessage('visual', '已将「' + info.fullName + '」重新设计为「' + design.name + '」，并应用回画布中的视觉节点；只修改这一帧，另外两帧保持原样，后续首版样片 v1 会直接采用新视觉。');
  }
  renderAll();
  if (hadCandidates) drainVisualQueue();
  if (hadCandidates) {
    if (willQueue) renderToast('已应用并排队 · 当前版本完成后会自动生成新版');
    else {
      const started = state.versions.find(v => v.originVisualDesignId === design.id && v.status === 'generating');
      renderToast(started ? '已应用' + info.short + '新设计 · 正在生成新版 v' + started.n : '已应用' + info.short + '新设计 · 准备生成新版');
    }
  } else {
    renderToast('已应用到画布 · ' + info.short + '新设计「' + design.name + '」将纳入首版生产');
  }
  const target = document.querySelector('#prodLayer .visual-frame[data-frame="' + f + '"]');
  if (target && target.focus) target.focus({ preventScroll: true });
}

/* ── queue drain used by startNewVersion on completion ──────────────── */
function drainVisualQueue() {
  if (!state || state.busyGenerate || !state.visualQueue.length) return false;
  if (!hasReadyCandidate()) return false;
  const job = state.visualQueue[0];
  const started = startNewVersion(job.description, job.options);
  if (started) { state.visualQueue.shift(); return true; }
  return false;
}

/* ── bindings (delegated once on the stable root) ───────────────────── */
function bindVisualStudio() {
  const root = $('visualStudioRoot'); if (!root) return;
  root.addEventListener('mousedown', e => {
    if (!studio) return;
    if (e.target && e.target.classList && e.target.classList.contains('studio-backdrop')) closeStudio();
  });
  root.addEventListener('click', e => {
    if (!studio) return;
    const el = e.target.closest('[data-studio-act]'); if (!el || el.disabled) return;
    const act = el.dataset.studioAct;
    if (act === 'close') closeStudio();
    else if (act === 'cancel') { const was = cancelStudioGeneration(); closeStudio(); renderToast(was ? '已取消重设计并关闭 · 未应用内容不会生效' : '已取消 · 本次预览未应用到画布'); }
    else if (act === 'frame') selectStudioFrame(el.dataset.frame);
    else if (act === 'history') selectStudioHistory(el.dataset.design);
    else if (act === 'chip') {
      if (!studio || studio.generating) return;
      studio.frames[studio.frame].draft = el.dataset.text || '';
      renderStudio('.studio-textarea');
      const ta = root.querySelector('.studio-textarea');
      if (ta) { ta.focus({ preventScroll: true }); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (_) { /* noop */ } }
    }
    else if (act === 'generate') startFrameRedesign();
    else if (act === 'apply') applyStudioDesign();
  });
  root.addEventListener('input', e => {
    const ta = e.target && e.target.closest ? e.target.closest('.studio-textarea') : null;
    if (!ta || !studio || studio.generating) return;
    studio.frames[studio.frame].draft = ta.value;
    updateStudioControls();
  });
  root.addEventListener('keydown', e => {
    if (!studio) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeStudio(); return; }
    if (e.key === 'Tab') {
      const focusables = Array.from(root.querySelectorAll('button, textarea, input, select, [href], [tabindex]:not([tabindex="-1"])')).filter(el => el instanceof HTMLElement && !el.disabled && el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === $('studioDialog') || !root.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    const typing = e.target && e.target.closest && e.target.closest('textarea, input, select, [contenteditable="true"]');
    if (typing) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !studio.generating) { e.preventDefault(); startFrameRedesign(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const idx = FRAME_ORDER.indexOf(studio.frame);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); selectStudioFrame(FRAME_ORDER[(idx + 1) % FRAME_ORDER.length]); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); selectStudioFrame(FRAME_ORDER[(idx - 1 + FRAME_ORDER.length) % FRAME_ORDER.length]); }
    else if (e.key === '1' || e.key === '2' || e.key === '3') { e.preventDefault(); selectStudioFrame(FRAME_ORDER[Number(e.key) - 1]); }
  });
}

/* ── 08 · interaction, policy, speed, reset, public QA API, boot ────── */
let policyOpen = false;
let composing = false;

function closePolicyMenu() {
  const menu = $('policyMenu'), btn = $('policyBtn');
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
  policyOpen = false;
}
function openPolicyMenu() {
  if (!state) return;
  const menu = $('policyMenu'), btn = $('policyBtn');
  if (!menu || !btn) return;
  menu.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  policyOpen = true;
  const checked = menu.querySelector('.policy-opt[aria-checked="true"]') || menu.querySelector('.policy-opt');
  if (checked) checked.focus({ preventScroll: true });
}
function setPolicy(next) {
  if (!state || (next !== 'auto' && next !== 'manual')) return false;
  if (state.policy === next) return false;
  if (next === 'manual') cancelReview('policy-manual');
  state.policy = next;
  addSystemMessage(next === 'auto'
    ? '审核授权已切换为「自动授权审核」：质检审片 Bot 已授权，将按初始需求与实时补充自动评估新版本并采用。'
    : '审核授权已切换为「人工确认」：质检审片 Bot 不自动采用新版，新候选只标「可用候选 · 待你选用」，由你点「采用此版」推进分发。');
  if (next === 'auto') {
    const latest = latestReadyVersion();
    if (latest) latest.autoHeld = false;
  }
  renderAll();
  if (next === 'auto') maybeAutoReview();
  return true;
}
function setSpeed(n) {
  n = Number(n);
  if (!state || !isFinite(n)) return false;
  n = clamp(n, 0.5, 8);
  state.speed = n;
  renderTopbar();
  return true;
}

function setChatOpen(open) {
  if (!state) return;
  state.chatOpen = !!open;
  renderTopbar();
  if (state.chatOpen) {
    requestAnimationFrame(() => {
      if (!state || !state.chatOpen) return;
      autoGrowInput();
      const scroll = $('chatScroll'); if (scroll) scroll.scrollTop = scroll.scrollHeight;
    });
  }
}
function ensureChatOpen() {
  if (!state || state.chatOpen) return;
  setChatOpen(true);
}

function submitComposer() {
  if (!state) return false;
  const ta = $('composerInput');
  if (state.busyGenerate) { syncSendButton(); return false; }
  const raw = ta ? ta.value : '';
  const text = normalizeText(raw);
  if (!text) {
    setHint(EMPTY_HINT, 'warn');
    if (ta) ta.focus({ preventScroll: true });
    return false;
  }
  const accepted = handleUserText(text);
  if (accepted) {
    if (ta) { ta.value = ''; autoGrowInput(); }
    if (state.hint === EMPTY_HINT || state.hintKind === 'warn') { state.hint = ''; state.hintKind = 'info'; }
    renderComposerChrome();
    if (ta) ta.focus({ preventScroll: true });
  }
  return accepted;
}
function handleUserText(text) {
  if (!state || state.busyGenerate) return false;
  if (!text) return false;
  if (!hasReadyCandidate()) { handleLiveSupplement(text); return true; }
  return startNewVersion(text);
}

function handleVoicePreview() {
  if (!state) return;
  const epoch = state.epoch;
  state.voicePreview = !state.voicePreview;
  renderNodes();
  if (state.voicePreview) {
    renderToast('节奏预览 · 本地模拟（无真实音轨）');
    setTimeout(() => {
      if (!state || state.epoch !== epoch || !state.voicePreview) return;
      state.voicePreview = false;
      renderNodes();
    }, 3600);
  }
}

function resetDemo() {
  if (!state) return;
  const policy = state.policy, speed = state.speed, chatOpen = state.chatOpen;
  closePolicyMenu();
  if (studio) closeStudio({ restore: false });
  cancelNodeDrag();
  if (state.player) closePlayer({ restore: false });
  cancelCameraTween();
  dragCtx = null;
  const vp = $('viewport'); if (vp) vp.classList.remove('is-panning');
  const ta = $('composerInput'); if (ta) { ta.value = ''; ta.style.height = '40px'; }
  const proot = $('playerRoot'); if (proot) proot.innerHTML = '';
  const troot = $('toastRoot'); if (troot) troot.innerHTML = '';
  const epoch = state.epoch + 1;
  state = createInitialState(epoch, speed, policy, chatOpen);
  renderAll();
  fitCamera({ animated: false });
  autoGrowInput();
  void initialFlow();
}

function bindUi() {
  const ta = $('composerInput'), sendBtn = $('sendBtn');
  ta.addEventListener('input', () => {
    if (!state) return;
    autoGrowInput();
    if (state.hintKind === 'warn' && normalizeText(ta.value)) {
      state.hint = ''; state.hintKind = 'info';
      renderComposerChrome();
    } else {
      syncSendButton();
    }
  });
  ta.addEventListener('compositionstart', () => { composing = true; });
  ta.addEventListener('compositionend', () => { composing = false; autoGrowInput(); syncSendButton(); });
  ta.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    if (composing || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    submitComposer();
  });
  sendBtn.addEventListener('click', () => submitComposer());

  $('chips').addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (!chip || chip.disabled || !state || state.busyGenerate) return;
    const text = chip.dataset.chip || '';
    if (!text) return;
    const accepted = handleUserText(text);
    if (accepted) {
      if (state.hintKind === 'warn') { state.hint = ''; state.hintKind = 'info'; }
      renderComposerChrome();
    }
  });
  $('composerCtx').addEventListener('click', e => {
    if (e.target.closest('#ctxCancel')) clearBaseChoice();
  });
  $('versions').addEventListener('click', e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn || btn.disabled || !state) return;
    const n = Number(btn.dataset.version), act = btn.dataset.act;
    if (act === 'open') openPlayer(n);
    else if (act === 'new') chooseBase(n);
    else if (act === 'use') {
      const hadFocus = document.activeElement === btn;
      adoptManual(n);
      if (hadFocus) {
        const target = document.querySelector('.vcard[data-version="' + n + '"] .v-new');
        if (target) target.focus({ preventScroll: true });
      }
    }
  });
  $('prodLayer').addEventListener('click', e => {
    if (e.target.closest('[data-act="voice-preview"]')) { handleVoicePreview(); return; }
    const frameBtn = e.target.closest('[data-act="open-frame"]');
    if (frameBtn && state && !state.player) openStudio(frameBtn.dataset.frame);
  });

  $('policyBtn').addEventListener('click', () => { if (policyOpen) closePolicyMenu(); else openPolicyMenu(); });
  $('policyMenu').addEventListener('click', e => {
    const opt = e.target.closest('.policy-opt'); if (!opt) return;
    const next = opt.dataset.policy;
    closePolicyMenu();
    setPolicy(next);
    $('policyBtn').focus({ preventScroll: true });
  });
  $('policyMenu').addEventListener('keydown', e => {
    const opts = Array.from($('policyMenu').querySelectorAll('.policy-opt'));
    const idx = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); opts[(idx + 1 + opts.length) % opts.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); opts[(idx - 1 + opts.length) % opts.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); opts[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); opts[opts.length - 1].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); closePolicyMenu(); $('policyBtn').focus(); }
    else if (e.key === 'Tab') { closePolicyMenu(); }
  });
  document.addEventListener('pointerdown', e => {
    if (policyOpen && !(e.target.closest && e.target.closest('.policy-wrap'))) closePolicyMenu();
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (studio) { closeStudio(); return; }
      if (state && state.player) { closePlayer(); return; }
      if (policyOpen) { closePolicyMenu(); $('policyBtn').focus(); }
    }
  });
  document.querySelectorAll('.speed-group [data-speed]').forEach(btn => btn.addEventListener('click', () => setSpeed(Number(btn.dataset.speed))));
  $('resetBtn').addEventListener('click', resetDemo);
  $('chatToggle').addEventListener('click', () => { if (state) setChatOpen(!state.chatOpen); });
  $('chatClose').addEventListener('click', () => { if (state) { setChatOpen(false); const fab = $('chatFab'); const toggle = $('chatToggle'); if (fab && getComputedStyle(fab).display !== 'none') fab.focus({ preventScroll: true }); else if (toggle) toggle.focus({ preventScroll: true }); } });
  $('chatFab').addEventListener('click', () => setChatOpen(true));
  $('chatScrim').addEventListener('click', () => setChatOpen(false));
  document.querySelectorAll('.side-toast-btn').forEach(btn => btn.addEventListener('click', () => {
    renderToast(btn.dataset.toast || (btn.title ? '原型演示：' + btn.title : '原型演示：该入口仅作展示'));
  }));
}

function boot() {
  state = createInitialState(1, 1, 'auto', defaultChatOpen());
  renderAll();
  fitCamera({ animated: false });
  autoGrowInput();
  bindUi();
  bindCamera();
  bindNodeDrag();
  bindVisualStudio();
  window.__MENG_LIVING__ = {
    getState: getSnapshot,
    setSpeed: setSpeed,
    restart: function () { resetDemo(); },
    reset: function () { resetDemo(); },
    setPolicy: setPolicy,
    restoreLayout: restoreDefaultLayout
  };
  void initialFlow();
}
boot();

})();
