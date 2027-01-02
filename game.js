(() => { // a function, not a bare block: Safari loses track of names in a block
'use strict';
const $ = id => document.getElementById(id);
const ipad = /iPad/.test(navigator.userAgent) || /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const UA = navigator.userAgent, tesla = /Tesla|QtCarBrowser/i.test(UA), nintendo = /Nintendo/i.test(UA), xbox = /Xbox/i.test(UA);
let touch = ipad || tesla || nintendo || matchMedia('(pointer:coarse)').matches, pad = null; document.body.classList.toggle('touch', touch); // pad = the controller in use, if any
const tele = /Tizen|SMART-?TV|SmartTV|Web0S|WebOS|HbbTV|BRAVIA|VIDAA|CrKey|Roku|GoogleTV|Android TV|\bAFT[A-Z]/i.test(UA); // televisions
document.body.classList.toggle('tv', xbox || tele); const weak = tesla || nintendo || xbox || tele;
/* graphics: four levels. Until the player picks one, the game picks: Low on televisions, Medium in a car, High elsewhere, and lower if this device was too slow last time */
const TIERS = ['low', 'med', 'high', 'ultra']; let gfx = 'auto', wasSlow = 0; try { const v = localStorage.getItem('rustbird-gfx'); gfx = { fast: 'low', best: 'high' }[v] || (TIERS.includes(v) ? v : 'auto'); wasSlow = +localStorage.getItem('rustbird-slow') || 0; } catch (e) {}
const autoQ = Math.max(0, (tele ? 0 : tesla ? 1 : 2) - wasSlow), Q = gfx === 'auto' ? autoQ : TIERS.indexOf(gfx), low = Q === 0, lite = Q < 2, ultra = Q === 3, litMat = o => { if (!lite) return new THREE.MeshStandardMaterial(o); const { roughness, metalness, ...rest } = o; return new THREE.MeshLambertMaterial(rest); }; let thrift = 0; // thrift goes up when the device is too slow
if (!window.PointerEvent) { // older browsers only report touches and the mouse
  const made = (type, src, o) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { pointerType: o.touch ? 'touch' : 'mouse', pointerId: o.id, clientX: o.x, clientY: o.y, movementX: o.mx || 0, movementY: o.my || 0 }); if (!src.target.dispatchEvent(e)) src.cancelable && src.preventDefault(); };
  for (const [a, b] of [['touchstart', 'pointerdown'], ['touchmove', 'pointermove'], ['touchend', 'pointerup'], ['touchcancel', 'pointercancel']]) addEventListener(a, e => { for (const t of e.changedTouches) made(b, e, { touch: 1, id: t.identifier + 2, x: t.clientX, y: t.clientY }); }, { passive: false });
  for (const [a, b] of [['mousedown', 'pointerdown'], ['mousemove', 'pointermove'], ['mouseup', 'pointerup']]) addEventListener(a, e => { if (!touch) made(b, e, { id: 1, x: e.clientX, y: e.clientY, mx: e.movementX, my: e.movementY }); });
  Element.prototype.setPointerCapture = () => {};
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// ten maps. The game picks one for every run, and crews always share the host's
const SEEDS = [1963, 4127, 7741, 10859, 23011, 35353, 48611, 59009, 71993, 86028];
let map = Math.floor(Math.random() * 10), nextMap = map, rng = Math.random, worldSeed = SEEDS[map], net = null, fid = 1, jid = 1; // airfields are built from a seed, so every player gets the same ones
const seeded = a => () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const R = (a = 1, b) => b === undefined ? rng() * a : a + rng() * (b - a);
const pick = a => a[Math.floor(rng() * a.length)];

/* ---------- the route ---------- */
const LEG = 2600;
const FIELDS = [
  { name: "Grandpa's farm", x: 0, kind: 'home', c: '#8aa84c', d: 'Load the fuel, wake the engine, say goodbye to the chickens.' },
  { name: 'Pinewood Strip', x: 90, kind: 'post', c: '#3f6b3c', d: 'A trading post hidden in the forest.' },
  { name: 'Redrock Base', x: -120, kind: 'enemy', c: '#c8663a', d: 'Held by raiders. Great loot, bad neighbours.' },
  { name: 'Ashfield', x: 60, kind: 'post', c: '#8b8278', d: 'A burnt-out town. The trader stayed.' },
  { name: 'Fort Frost', x: -80, kind: 'enemy', c: '#e9f0f2', d: 'Snow, wind and the most guards on the route.' },
  { name: 'Harbor Road', x: 110, kind: 'post', c: '#7fae5a', d: 'Last fuel and last trader before the city.' },
  { name: 'Haven City', x: 0, kind: 'city', c: '#f5c543', d: 'Lights on, no sirens. Land here and you made it.' }
].map((f, i) => ({ ...f, i, b: i, hw: 15, hl: 232, z: -i * LEG }));
const LAST = FIELDS.length - 1, END = LEG * LAST;
// a small town on every flight. p = how far along the route, in flights
const TOWNS = [
  { name: 'Willow Creek', p: .5, x: -120, kind: 'ghost' }, { name: 'Millbrook', p: 1.27, x: -60, kind: 'town' }, { name: 'Copper Gulch', p: 2.75, x: 120, kind: 'ghost' },
  { name: 'Emberton', p: 3.27, x: -90, kind: 'town' }, { name: 'Old Frostwick', p: 4.75, x: 100, kind: 'ghost' }, { name: 'Fairview', p: 5.27, x: -80, kind: 'town' }
].map((f, k) => ({ ...f, i: LAST + 1 + k, b: Math.min(5, Math.round(f.p)), hw: 11, hl: 180, z: -f.p * LEG }));
const SITES = [...FIELDS, ...TOWNS], siteAt = z => SITES.reduce((a, f) => Math.abs(f.z - z) < Math.abs(a.z - z) ? f : a), inTown = (x, z, w = 120, l = 270) => TOWNS.some(f => Math.abs(x - f.x) < w && Math.abs(z - f.z) < l);
let hilly = 1, dips = .36, off = 0;
function layTowns() { // each map has its own town spots and its own hills
  const r = seeded(SEEDS[map]); off = map * 31;
  TOWNS.forEach((t, k) => {
    t.p0 = t.p0 || t.p; t.x0 = t.x0 || t.x; const a = r(), b = r(), c = r();
    if (map) { t.p = Math.floor(t.p0) + (k ? (a < .5 ? .27 : .75) : .42 + a * .16); t.x = (b < .5 ? -1 : 1) * (60 + c * 60); } else { t.p = t.p0; t.x = t.x0; }
    t.z = -t.p * LEG; t.b = Math.min(5, Math.round(t.p));
  });
  hilly = map ? .8 + r() * .5 : 1; dips = map ? .32 + r() * .12 : .36;
  $('dots').innerHTML = FIELDS.map(f => `<u style="left:${f.i / LAST * 100}%"></u>`).join('') + TOWNS.map(f => `<s style="left:${f.p / LAST * 100}%"></s>`).join('');
}
$('stops').innerHTML = FIELDS.map(f => `<li style="--c:${f.c}"><b>${f.name}</b><span>${f.d}</span></li>`).join('');
layTowns();

/* ---------- items ---------- */
const svg = s => `<svg viewBox="0 0 32 32">${s}</svg>`;
const ITEMS = {
  fuel: { n: 'Fuel can', col: 0xd8392b, ic: svg('<path d="M6 9h14l6 5v15H6z" fill="#d8392b"/><path d="M8 9V4h9v5M10 14l10 10M20 14 10 24" fill="none" stroke="#fff1d6" stroke-width="2.5"/>') },
  parts: { n: 'Engine parts', col: 0x8f9aa3, ic: svg('<circle cx="16" cy="16" r="9" fill="none" stroke="#aeb9c1" stroke-width="6"/><path d="M16 1v7M16 24v7M1 16h7M24 16h7M5 5l5 5M22 22l5 5M27 5l-5 5M10 22l-5 5" stroke="#aeb9c1" stroke-width="4"/>') },
  patch: { n: 'Patch kit', col: 0xc58f52, ic: svg('<rect x="3" y="7" width="26" height="19" rx="2" fill="#c58f52"/><path d="M7 11h.1M25 11h.1M7 22h.1M25 22h.1" stroke="#1d1512" stroke-width="3" stroke-linecap="round"/><path d="M4 19 28 13" stroke="#e5e5e5" stroke-width="5"/>') },
  med: { n: 'Bandage', col: 0xffffff, ic: svg('<rect x="3" y="7" width="26" height="20" rx="3" fill="#fff"/><path d="M16 11v12M10 17h12" stroke="#d8392b" stroke-width="5"/>') },
  watch: { n: 'Gold watch', v: 40, col: 0xf5c543, ic: svg('<path d="M11 2h10v28H11z" fill="#7a4a2a"/><circle cx="16" cy="16" r="9" fill="#f5c543"/><path d="M16 10v6l4 2" fill="none" stroke="#1d1512" stroke-width="2"/>') },
  radio: { n: 'Old radio', v: 30, col: 0x7a4a2a, ic: svg('<path d="M8 10 22 2" stroke="#ccc" stroke-width="2"/><rect x="2" y="10" width="28" height="18" rx="2" fill="#8a5632"/><circle cx="11" cy="19" r="6" fill="#1d1512"/><path d="M20 15h7M20 20h7" stroke="#f5c543" stroke-width="2.5"/>') },
  art: { n: 'Painting', v: 65, col: 0x4f7fa8, ic: svg('<rect x="2" y="5" width="28" height="22" fill="#d39b2e"/><rect x="6" y="9" width="20" height="14" fill="#6fb0d0"/><path d="M6 23l7-9 5 6 3-3 5 6z" fill="#3f6b3c"/>') },
  gold: { n: 'Gold bar', v: 120, col: 0xffd34d, ic: svg('<path d="M8 11h16l6 13H2z" fill="#f5c543"/><path d="M8 11h16l2 4H6z" fill="#ffe894"/>') },
  medkit: { n: 'First aid kit', col: 0xd8392b, ic: svg('<path d="M11 8V4h10v4" fill="none" stroke="#fff1d6" stroke-width="3"/><rect x="2" y="8" width="28" height="20" rx="3" fill="#d8392b"/><path d="M16 12v12M10 18h12" stroke="#fff" stroke-width="5"/>') },
  nade: { n: 'Grenade', col: 0x4f6138, ic: svg('<path d="M13 4h7v5h-7z" fill="#8f9aa3"/><path d="M20 5q8 1 6 11" fill="none" stroke="#d9d2c0" stroke-width="2.5"/><ellipse cx="16" cy="19" rx="9" ry="10" fill="#6d8548"/><path d="M8 16h16M8 22h16M13 10v18M19 10v18" stroke="#3d4b2a" stroke-width="1.5"/>') },
  coffee: { n: 'Hot coffee', col: 0xe8ddc8, ic: svg('<path d="M5 12h17v10q0 7-8 7h-1q-8 0-8-7z" fill="#fff1d6"/><path d="M22 15h3q4 0 4 4t-4 4h-3" fill="none" stroke="#fff1d6" stroke-width="3"/><path d="M7 14h13v3H7z" fill="#6b4226"/><path d="M10 9q-2-3 0-6M16 9q-2-3 0-6" fill="none" stroke="#cfc6b4" stroke-width="2"/>') },
  medal: { n: 'War medal', v: 90, col: 0xe0a83a, ic: svg('<path d="M8 2h16l-5 13h-6z" fill="#b3362a"/><path d="M14 2h4l-1 13h-2z" fill="#fff1d6"/><circle cx="16" cy="21" r="9" fill="#e0a83a"/><path d="m16 14 2 5h5l-4 3 2 5-5-3-5 3 2-5-4-3h5z" fill="#fff0b8"/>') },
  ruby: { n: 'Ruby', v: 160, col: 0xd81f3c, ic: svg('<path d="M9 5h14l7 9-14 15L2 14z" fill="#d81f3c"/><path d="M9 5l3 9h8l3-9zM12 14l4 15 4-15z" fill="#ff7184"/>') },
  crown: { n: 'Lost crown', v: 230, col: 0xffd34d, ic: svg('<path d="M3 8l7 7 6-11 6 11 7-7-3 19H6z" fill="#f5c543"/><path d="M6 23h20v4H6z" fill="#b98a22"/><circle cx="16" cy="19" r="2.500" fill="#d81f3c"/><circle cx="9.500" cy="20" r="2" fill="#4fa3d8"/><circle cx="22.500" cy="20" r="2" fill="#4fa3d8"/>') },
  rocket: { n: 'Jet fuel', col: 0x3f8fd0, ic: svg('<path d="M9 7h14v22H9z" fill="#3f8fd0"/><path d="M12 3h8v4h-8z" fill="#8f9aa3"/><path d="M18 10l-6 9h4l-2 8 7-10h-4z" fill="#ffe27a"/>') },
  goldkit: { n: 'Golden toolbox', col: 0xf5c543, ic: svg('<path d="M11 10V5h10v5" fill="none" stroke="#b98a22" stroke-width="3"/><rect x="2" y="10" width="28" height="18" rx="2" fill="#f5c543"/><path d="M2 17h28" stroke="#b98a22" stroke-width="2.500"/><path d="M13 15h6v5h-6z" fill="#fff0b8"/>') },
  chest: { n: 'War chest', pay: 1, col: 0x7a4a2a, ic: '' },
  ammo: { n: 'Ammo', auto: 1, col: 0x55663a, ic: svg('<path d="M5 12h5v16H5zM14 12h5v16h-5zM23 12h5v16h-5z" fill="#d39b2e"/><path d="M5 12q2-9 5 0zM14 12q2-9 5 0zM23 12q2-9 5 0z" fill="#c5714a"/>') },
  safe: { n: 'Old safe', pay: 1, col: 0x4a4f57, ic: '' },
  cash: { n: 'Cash', auto: 1, pay: 1, col: 0x6fa35a, ic: '' }
};
const GUNS = {
  wrench: { n: "Grandpa's wrench", dmg: 45, cd: .5, melee: 1, col: 0x8f9aa3, ic: svg('<path d="M7 26 20 12" stroke="#aeb9c1" stroke-width="5" stroke-linecap="round"/><path d="M28 7a7 7 0 1 1-6-4l-3 5 4 4z" fill="#aeb9c1"/>') },
  pistol: { n: 'Old revolver', dmg: 36, cd: .34, spread: .008, col: 0x33363a, ic: svg('<path d="M3 9h26v5H17l-1 3h-4L9 28H3l3-14H3z" fill="#77706a"/><path d="M6 14h6L9 28H3z" fill="#7a4a2a"/><circle cx="14" cy="12" r="3.500" fill="#aeb9c1"/>') },
  shotgun: { n: 'Shotgun', dmg: 20, cd: .85, n2: 7, spread: .06, col: 0x6b4630, ic: svg('<path d="M1 14h8l3-2v5l-4 2-5 5H0z" fill="#8a5632"/><path d="M10 11h22v2.500H10zM10 14h22v2.500H10z" fill="#9aa3a9"/><path d="M17 16h8v3h-8z" fill="#8a5632"/>') },
  rifle: { n: 'Hunting rifle', dmg: 80, cd: .75, spread: .001, col: 0x6b4630, ic: svg('<path d="M1 15h20v4h-9l-4 2-4 5H0z" fill="#8a5632"/><path d="M12 13h20v2.500H12z" fill="#9aa3a9"/><path d="M11 7h10v4H11z" fill="#6d7a7c"/>') },
  carbine: { n: 'Army carbine', dmg: 42, cd: .26, spread: .006, col: 0x5b4a3a, ic: svg('<path d="M1 13h18v5h-8l-4 2-3 5H0z" fill="#6b7a4c"/><path d="M12 11h18v3H12z" fill="#9aa3a9"/><path d="M14 18h5l-1 8h-4z" fill="#55605a"/>') },
  sabre: { n: "Captain's sabre", dmg: 130, cd: .42, melee: 1, col: 0xd9e0e4, ic: svg('<path d="M28 2q0 14-17 20l-2-2Q22 12 28 2z" fill="#e6edf0"/><path d="M5 17l10 9" stroke="#f5c543" stroke-width="4"/><path d="M9 22l-6 7" stroke="#7a4a2a" stroke-width="4.500"/>') },
  tommy: { n: 'Tommy gun', dmg: 25, cd: .1, spread: .022, col: 0x3c4148, ic: svg('<path d="M1 12h7l3 3-4 2-4 6H0z" fill="#8a5632"/><path d="M8 10h23v4H8z" fill="#9aa3a9"/><circle cx="17" cy="19" r="6" fill="#77838a"/><circle cx="17" cy="19" r="2" fill="#3d4247"/><path d="M24 14h4v6h-4z" fill="#8a5632"/>') },
  goldgun: { n: 'Golden revolver', dmg: 95, cd: .36, spread: .004, col: 0xf5c543, ic: svg('<path d="M3 9h26v5H17l-1 3h-4L9 28H3l3-14H3z" fill="#f5c543"/><path d="M6 14h6L9 28H3z" fill="#fff1d6"/><circle cx="14" cy="12" r="3.500" fill="#b98a22"/>') }
}, FIST = { n: 'Empty hands', dmg: 20, cd: .4, melee: 1 }, RELICS = ['sabre', 'tommy', 'goldgun'];
const owns = (o, k) => Object.prototype.hasOwnProperty.call(o, k), thing = t => typeof t !== 'string' ? null : owns(ITEMS, t) ? ITEMS[t] : owns(GUNS, t) ? GUNS[t] : null; // anything that fits in a slot
const WARES = [
  ['fuel', 35, 'Fills 35% of the tank', 'Supplies'], ['parts', 50, 'Engine condition +30', 'Supplies'], ['patch', 35, 'Airframe +35', 'Supplies'],
  ['med', 20, 'Health +45', 'Supplies'], ['medkit', 45, 'Health all the way up', 'Supplies'], ['coffee', 15, 'Run faster for 45 seconds', 'Supplies'],
  ['ammo', 20, '20 rounds', 'Weapons'], ['nade', 30, 'Throw it at a group of raiders', 'Weapons'], ['shotgun', 110, 'Best up close', 'Weapons'], ['rifle', 160, 'Best far away', 'Weapons'], ['carbine', 210, 'Fast and steady', 'Weapons'],
  ['belt', 150, 'Grandpa fires much faster', 'Plane upgrades'], ['tank', 140, 'Holds 40% more fuel', 'Plane upgrades'], ['cool', 120, 'Runs cooler at full throttle', 'Plane upgrades'], ['saver', 150, 'Burns 20% less fuel', 'Plane upgrades'], ['prop', 160, '15% more power', 'Plane upgrades'], ['armor', 170, 'The plane takes 30% less damage', 'Plane upgrades'], ['tires', 90, 'Softer landings and no damage on rough ground', 'Plane upgrades'],
  ['vest', 130, 'You take 25% less damage', 'For you'], ['boots', 80, 'Walk and run 18% faster', 'For you'], ['mag', 70, 'Get 50% more from every ammo box', 'For you']
];
// small-town stores sell everyday things cheaper and pay more for valuables; trading posts sell everything
const STORE = ['fuel', 'parts', 'patch', 'med', 'medkit', 'coffee', 'ammo', 'nade', 'shotgun', 'vest', 'boots', 'mag'], USED = { fuel: 15, parts: 20, patch: 15, med: 10, medkit: 20, nade: 12, coffee: 5, rocket: 60, goldkit: 80, wrench: 5, pistol: 15, shotgun: 45, rifle: 65, carbine: 85, sabre: 140, tommy: 170, goldgun: 190 };
const UPS = ['belt', 'tank', 'cool', 'armor', 'prop', 'tires', 'saver'], OWN = ['vest', 'boots', 'mag']; // for the plane, for you. The order of UPS is what co-op sends
const price = (c, f) => f.kind === 'town' ? Math.round(c * .17) * 5 : c, worth = (t, f) => ITEMS[t] && ITEMS[t].v ? Math.round(ITEMS[t].v * (f.kind === 'town' ? 1.2 : 1)) : USED[t] || 0;
const WNAME = { belt: 'Machine gun for Grandpa', tank: 'Bigger fuel tank', cool: 'New radiator', armor: 'Steel plates', prop: 'New propeller', tires: 'Big soft tires', saver: 'Fuel saver', vest: 'Padded vest', boots: 'Running boots', mag: 'Ammo pouch' };
const gunIc = svg('<path d="M1 12h27v4H15l-2 5H9l1-5H7l-3 7H0z" fill="#5b3a26"/><path d="M12 11h20v3H12z" fill="#555"/>');
const UIC = { belt: gunIc, tank: svg('<rect x="2" y="8" width="28" height="17" rx="8" fill="#b3402c"/><path d="M10 8v17M22 8v17" stroke="#1d1512" stroke-width="2"/><path d="M14 4h5v4h-5z" fill="#1d1512"/>'), cool: svg('<rect x="3" y="5" width="26" height="22" fill="#6d7a7c"/><path d="M8 5v22M13 5v22M18 5v22M23 5v22" stroke="#1d1512" stroke-width="2"/>'), armor: svg('<path d="M16 2l12 4v10q0 9-12 14Q4 25 4 16V6z" fill="#6d7a7c"/><path d="M16 2v28" stroke="#1d1512" stroke-width="2"/>'), prop: svg('<path d="M14 2h4l2 11h-8zM14 30h4l2-11h-8z" fill="#8a5632"/><circle cx="16" cy="16" r="5" fill="#b3402c"/>'), tires: svg('<circle cx="16" cy="16" r="13" fill="#2b2522"/><circle cx="16" cy="16" r="6" fill="#b98a22"/>'), saver: svg('<path d="M16 2q11 14 11 19a11 9 0 0 1-22 0Q5 16 16 2z" fill="#b3402c"/><path d="M10 21l4 4 8-8" fill="none" stroke="#fff1d6" stroke-width="3"/>'), vest: svg('<path d="M6 3h6q4 6 8 0h6v9l3 3v14H3V15l3-3z" fill="#4f6138"/><path d="M16 9v20M7 20h6M19 20h6" stroke="#1d1512" stroke-width="2"/>'), boots: svg('<path d="M9 3h11v14l9 4v6H9z" fill="#7a4a2a"/><path d="M7 27h23v3H7z" fill="#1d1512"/>'), mag: ITEMS.ammo.ic };

/* ---------- state ---------- */
const fresh = () => ({ at: 0, money: 20, hp: 100, ammo: 24, bag: ['wrench', 'pistol', null, null, null, null, null, null], sel: 1, up: {}, own: {}, dens: {}, fuel: 30, eng: 55, hull: 75, time: .36, front: 1500, kills: 0, secs: 0, lvl: 'norm' });
let S = fresh(), mode = 'menu', paused = false, save = null; // runs are never saved; an old save only counts as starting money
try { save = JSON.parse(localStorage.getItem('rustbird63')); } catch (e) {}
/* ---------- difficulty: every number multiplies the normal game ---------- */
const LEVELS = { // foe = enemy health, hurt = damage you and the plane take, aim = enemy aim, gap = time between fighters, pay = money and ammo found
  easy: { n: 'Easy', d: 'Enemies are weaker and miss more. You find more money, burn less fuel, and the front line is slow.', foe: .75, hurt: .6, aim: .7, front: .7, burn: .8, gap: 1.4, pay: 1.5, raid: 0 },
  norm: { n: 'Normal', d: 'The trip as Grandpa planned it.', foe: 1, hurt: 1, aim: 1, front: 1, burn: 1, gap: 1, pay: 1, raid: 0 },
  hard: { n: 'Hard', d: 'Tougher enemies with better aim. Less money, thirstier engine, and the front line is faster.', foe: 1.25, hurt: 1.35, aim: 1.15, front: 1.25, burn: 1.1, gap: .8, pay: .8, raid: 0 },
  nite: { n: 'Nightmare', d: 'Everything hits hard and money is scarce. Bigger night raids, more fighters, and the front line moves fast.', foe: 1.5, hurt: 1.75, aim: 1.3, front: 1.5, burn: 1.2, gap: .6, pay: .6, raid: 1 }
}, LV = Object.keys(LEVELS);
let level = 'norm'; try { const l = localStorage.getItem('rustbird-level'); if (LV.includes(l)) level = l; } catch (e) {}
const dif = () => LEVELS[S.lvl] || LEVELS.norm;
function drawLevels() { for (const i of ['lvls', 'crewlvls']) { $(i).innerHTML = LV.map(k => `<button data-lvl="${k}" aria-pressed="${k === level}">${LEVELS[k].n}</button>`).join(''); $(i + 'd').textContent = LEVELS[level].d; } }
for (const i of ['lvls', 'crewlvls']) $(i).onclick = e => { const b = e.target.closest('button'); if (!b) return; level = b.dataset.lvl; try { localStorage.setItem('rustbird-level', level); } catch (e) {} drawLevels(); $(i).querySelector(`[data-lvl=${level}]`).focus(); };
drawLevels();

/* ---------- classes and savings ---------- */
const JOBS = {
  mech: { n: 'Mechanic', ic: ITEMS.parts.ic, d: 'Repairs and fuel cans do 65% more, and you can fix the plane in mid-air. The engine starts in fewer pulls. Starts with engine parts and a patch.' },
  gun: { n: 'Gunner', ic: gunIc, d: 'Hits 35% harder and shoots faster. Grandpa hits harder too when you fly. Starts with 40 extra rounds.' },
  med: { n: 'Medic', ic: ITEMS.med.ic, d: 'Heals slowly all the time. Bandages heal more and reach nearby friends. Gets downed friends up at once. Starts with 2 bandages.' }
};
let job = 'mech', bank = 0;
try { const j = localStorage.getItem('rustbird-job'), b = localStorage.getItem('rustbird-bank'); if (JOBS[j]) job = j; bank = Math.max(0, Math.round(b === null ? (save && save.money) || 0 : +b || 0)); } catch (e) {}
const is = j => S.job === j, purse = () => Math.max(20, bank);
function setJob(j) { job = j; try { localStorage.setItem('rustbird-job', j); } catch (e) {} drawJobs(); }
const put = t => { const i = S.bag.indexOf(null); if (i < 0) return -1; S.bag[i] = t; return i; }, full = () => !S.bag.includes(null), holding = () => S.bag[S.sel] || null, arm = () => GUNS[holding()] || FIST;
function kit() { if (is('mech')) ['parts', 'patch'].forEach(put); if (is('gun')) S.ammo += 40; if (is('med')) ['med', 'med'].forEach(put); }
/* ---------- badges, and the title each one unlocks: kept on this device ---------- */
const wingIc = svg('<path d="M14 2h4l1 9 12 6v4l-12-3-1 7 4 3v2l-6-1-6 1v-2l4-3-1-7-12 3v-4l12-6z" fill="#3f6f8c"/>'), houseIc = svg('<path d="M3 15 16 4l13 11v14H3z" fill="#8a5632"/><path d="M12 18h8v11h-8z" fill="#1d1512"/>'), doorIc = svg('<path d="M4 29V13a12 11 0 0 1 24 0v16z" fill="#77706a"/><path d="M10 29V15a6 6 0 0 1 12 0v14z" fill="#1d1512"/>'), skullIc = svg('<path d="M4 14a12 11 0 0 1 24 0v8h-5v6H9v-6H4z" fill="#d9d2c0"/><circle cx="11.500" cy="15" r="3.500" fill="#1d1512"/><circle cx="20.500" cy="15" r="3.500" fill="#1d1512"/>'), cityIc = svg('<path d="M2 29V14h8V4h10v8h10v17z" fill="#b98a22"/><path d="M13 8h4M13 13h4M13 18h4M5 18h2M5 23h2M23 17h3M23 22h3" stroke="#fff1d6" stroke-width="2.500"/>'), crewIc = svg('<circle cx="10" cy="10" r="6" fill="#3f6f8c"/><circle cx="23" cy="12" r="5" fill="#b3402c"/><path d="M1 29q0-12 9-12t9 12zM20 29q0-7-2-10 12-3 13 10z" fill="#4f6138"/>');
const BADGES = { // name, how to get it, title, what is counted, how many, picture
  air: ['Wheels up', 'Take off for the first time', 'Pilot', 'air', 1, wingIc], land: ['Safe and sound', 'Land at a new airfield', 'Traveler', 'land', 1, wingIc], soft: ['Like a feather', 'Make a really soft landing', 'Smooth Flyer', 'soft', 1, wingIc],
  ghost: ['Anyone home?', 'Stop at an abandoned town', 'Ghost Hunter', 'ghost', 1, houseIc],
  kill: ['Fighting back', 'Beat 10 enemies with your crew or alone', 'Fighter', 'kill', 10, gunIc], kill2: ['Raider trouble', 'Beat 100 enemies', 'Raider Hunter', 'kill', 100, gunIc],
  jet: ['Got him!', 'Shoot down an enemy fighter', 'Sky Hunter', 'jet', 1, wingIc], jet2: ['Rule the sky', 'Shoot down 15 enemy fighters', 'Ace', 'jet', 15, wingIc],
  den: ['Down we go', 'Enter a dungeon', 'Explorer', 'den', 1, doorIc], chest: ['Jackpot', 'Open a war chest in a dungeon', 'Treasure Hunter', 'chest', 1, ITEMS.goldkit.ic], boss: ['Big trouble', 'Beat a dungeon boss', 'Boss Slayer', 'boss', 1, skullIc], relic: ['One of a kind', 'Find a dungeon weapon', 'Relic Keeper', 'relic', 1, GUNS.sabre.ic], crown: ['Finders keepers', 'Find a lost crown', 'Royalty', 'crown', 1, ITEMS.crown.ic], den5: ['Every last one', 'Enter all 5 dungeons in one run', 'Dungeon Master', 'den5', 1, doorIc],
  rich: ['Deep pockets', 'Have $500 at once', 'High Roller', 'rich', 500, ITEMS.gold.ic], up: ['Better than new', 'Buy an upgrade for the plane', 'Tinkerer', 'up', 1, ITEMS.parts.ic], ups: ['Grandpa would cry', 'Have every plane upgrade in one run', 'Master Mechanic', 'ups', 1, ITEMS.parts.ic],
  crew: ['Better together', 'Play with a friend', 'Wingman', 'crew', 1, crewIc], save: ['On your feet', 'Help a friend up as a medic', 'Life Saver', 'save', 1, ITEMS.med.ic],
  haven: ['We made it', 'Reach Haven City', 'Survivor', 'haven', 1, cityIc], hard: ['The hard way', 'Reach Haven City on Hard or Nightmare', 'War Hero', 'hard', 1, cityIc], nite: ['Wide awake', 'Reach Haven City on Nightmare', "Legend of '63", 'nite', 1, cityIc]
};
const load = k => { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
const stats = load('rustbird-stats'), won = load('rustbird-badges'), titleOf = id => typeof id === 'string' && owns(BADGES, id) ? BADGES[id][2] : '';
let worn = '', seenK = -1; try { const w = localStorage.getItem('rustbird-title'); if (titleOf(w) && won[w]) worn = w; } catch (e) {}
function did(k, n = 1, top) {
  const was = +stats[k] || 0; stats[k] = top ? Math.max(was, n) : was + n; let fresh = 0;
  for (const id in BADGES) { const b = BADGES[id]; if (b[3] === k && !won[id] && stats[k] >= b[4]) { won[id] = 1; fresh = 1; toast(b); } }
  try { localStorage.setItem('rustbird-stats', JSON.stringify(stats)); if (fresh) localStorage.setItem('rustbird-badges', JSON.stringify(won)); } catch (e) {}
}
const both = k => { did(k); cast('did', k); }; // something the whole crew gets credit for
const toasts = []; let toasting = false;
function toast(b) { if (b) toasts.push(b); if (toasting || !toasts.length) return; const t = toasts.shift(); toasting = true; $('toast').innerHTML = `${t[5]}<div><b>Badge: ${t[0]}</b><span>New title: ${t[2]}</span></div>`; $('toast').hidden = false; [660, 880, 1320].forEach((f, i) => setTimeout(() => beep(f, f, .18, .14, 'triangle'), i * 110)); setTimeout(() => { $('toast').hidden = true; toasting = false; toast(); }, 3800); }
function drawBadges() {
  const n = Object.keys(BADGES).filter(k => won[k]).length, all = Object.keys(BADGES).length; $('badgen').textContent = `You have ${n} of ${all} badges. Each one also unlocks a title you can wear.`;
  $('badgel').innerHTML = Object.entries(BADGES).map(([k, b]) => `<div class="${won[k] ? 'got' : ''}">${b[5]}<span>${b[0]}<small>${b[1]}${!won[k] && b[4] > 1 ? ` (${k === 'rich' ? '$' : ''}${Math.min(b[4], Math.round(+stats[b[3]] || 0))} of ${b[4]})` : ''}</small></span><b>${won[k] ? 'Earned' : 'Locked'}</b></div>`).join('');
}
function drawTitles() {
  $('titlen').textContent = worn ? `You are wearing "${titleOf(worn)}". Friends see it over your head.` : 'Pick a title to wear. Friends see it over your head.';
  $('titlel').innerHTML = `<button data-id="" aria-pressed="${!worn}">No title</button>` + Object.entries(BADGES).sort((a, b) => !!won[b[0]] - !!won[a[0]]).map(([k, b]) => `<button data-id="${k}" aria-pressed="${k === worn}" ${won[k] ? '' : 'disabled'}>${b[2]}<small>${won[k] ? b[0] : b[1]}</small></button>`).join('');
}
// what you take into the next run: your purse, or as a guest your own savings plus what the crew earned while you were aboard
function bankNow() {
  if (mode === 'menu') return; bank = guest() ? net.bank0 + (net.base === undefined ? 0 : Math.max(0, S.money - net.base)) : S.money;
  try { localStorage.setItem('rustbird-bank', bank); } catch (e) {}
}
addEventListener('pagehide', bankNow);
const jobCards = () => Object.entries(JOBS).map(([k, j]) => `<button data-job="${k}" aria-pressed="${k === job}">${j.ic}<span>${j.n}<small>${j.d}</small></span></button>`).join('');
function drawJobs() { $('jobs').innerHTML = $('crewjobs').innerHTML = jobCards(); }
let jobThen = null;
function pickJob(fn) { jobThen = fn; drawJobs(); $('savings').textContent = `You start with $${purse()}${bank > 20 ? ' from your last run' : ''}. Whatever you have at the end of a run comes with you to the next one.`; $('job').hidden = false; $('jobs').querySelector(`[data-job=${job}]`).focus(); }
$('jobs').onclick = e => { const b = e.target.closest('button'); if (!b) return; setJob(b.dataset.job); $('job').hidden = true; const f = jobThen; jobThen = null; if (f) f(); };
$('crewjobs').onclick = e => { const b = e.target.closest('button'); if (b) { setJob(b.dataset.job); $('crewjobs').querySelector(`[data-job=${job}]`).focus(); } };
$('jobx').onclick = () => { $('job').hidden = true; };
/* ---------- settings: kept on this device ---------- */
const OPTS = { vol: [70, 0, 100, v => v ? v + '%' : 'Off'], sens: [100, 20, 300, v => v + '%'], fov: [74, 60, 100, v => v + '°'] }, opt = {};
try { Object.assign(opt, JSON.parse(localStorage.getItem('rustbird-settings')) || {}); } catch (e) {}
for (const k in OPTS) { const [d, lo, hi] = OPTS[k]; opt[k] = Number.isFinite(opt[k]) ? Math.min(hi, Math.max(lo, opt[k])) : d; }
const loud = () => opt.vol / 140, sens = () => opt.sens / 100, zoom = () => opt.fov / 74;
function drawOpts() { for (const k in OPTS) { const t = OPTS[k][3](opt[k]); $('o-' + k).value = opt[k]; $('o-' + k).setAttribute('aria-valuetext', t); $('v-' + k).textContent = t; } }
function setOpt(k, v) { opt[k] = +v; try { localStorage.setItem('rustbird-settings', JSON.stringify(opt)); } catch (e) {} drawOpts(); if (k === 'vol') { if (muted) mute(); else if (master) master.gain.value = loud(); } }
const GFX = { low: ['Low', 'Runs the smoothest. Best for TVs and slow devices.'], med: ['Medium', 'Shadows, grass and a sharper picture, still light to run.'], high: ['High', 'Detailed surfaces and real lighting. Good for most computers and iPads.'], ultra: ['Ultra', 'The sharpest picture, the finest surfaces and the longest view. Needs a fast computer.'] }, gfx0 = gfx;
const gfxNow = () => gfx === 'auto' ? TIERS[Math.max(0, tele ? 0 : tesla ? 1 : 2)] : gfx;
function drawGfx() { const on = gfx === gfx0 ? TIERS[Q] : gfxNow(); $('gfx').innerHTML = Object.entries(GFX).map(([k, v]) => `<button data-g="${k}" aria-pressed="${k === on}">${v[0]}</button>`).join(''); $('gfxd').textContent = GFX[on][1] + (on !== TIERS[Q] ? ' The page reloads when you press Done.' : gfx === 'auto' ? ' Picked for your device.' : ''); }
function setGfx(k) { gfx = k; try { localStorage.setItem('rustbird-gfx', k); localStorage.removeItem('rustbird-slow'); } catch (e) {} drawGfx(); }
$('gfx').onclick = e => { const b = e.target.closest('button'); if (b) { setGfx(b.dataset.g); $('gfx').querySelector(`[data-g=${b.dataset.g}]`).focus(); } };
const shutOpts = () => { if ((gfx === gfx0 ? TIERS[Q] : gfxNow()) !== TIERS[Q]) return location.reload(); $('opts').hidden = true; $('setb').focus(); };
for (const k in OPTS) $('o-' + k).oninput = e => setOpt(k, e.target.value);
$('o-vol').onchange = () => { audio(); beep(700, 500, .12, .2); };
$('badgeb').onclick = () => { drawBadges(); $('badges').hidden = false; $('badges').firstElementChild.scrollTop = 0; $('badgex').focus(); };
$('titleb').onclick = () => { drawTitles(); $('titles').hidden = false; $('titles').firstElementChild.scrollTop = 0; $('titlel').querySelector('[aria-pressed=true]').focus(); };
$('badgex').onclick = () => { $('badges').hidden = true; $('badgeb').focus(); }; $('titlex').onclick = () => { $('titles').hidden = true; $('titleb').focus(); };
$('titlel').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; worn = b.dataset.id; try { localStorage.setItem('rustbird-title', worn); } catch (e) {} drawTitles(); $('titlel').querySelector('[aria-pressed=true]').focus(); };
$('setb').onclick = () => { drawOpts(); drawGfx(); $('opts').hidden = false; $('o-vol').focus(); };
$('optx').onclick = shutOpts; $('optr').onclick = () => { for (const k in OPTS) setOpt(k, OPTS[k][0]); setGfx('auto'); };
$('opts').onkeydown = e => { if (e.key === 'Escape') shutOpts(); };
const P = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, v: 0, thr: 0, on: false, heat: 20, ground: true, taps: 0, air: 0, cd: 0, bump: 0, spin: 0 };
const ME = { x: 8, y: 0, z: 0, yaw: 0, pitch: 0, vy: 0, cd: 0, bob: 0, inv: 0 };
let jets = [], shots = [], flak = [], raidT = 20, jetT = 30, flakT = 2, quitDone = false, alertT = 0, talkT = 0, hurt = 0, shake = 0, near = null, tips = {};

/* ---------- three ---------- */
const scene = new THREE.Scene();
let gl;
{ // ask for the best 3D first, then simpler kinds, each on a fresh canvas
  const why = [], tries = [...(low ? [] : [[THREE.WebGLRenderer, { antialias: true }]]), [THREE.WebGLRenderer, low ? { antialias: false, powerPreference: 'high-performance' } : { antialias: false }], [THREE.WebGL1Renderer, { antialias: false }]];
  const plain = new URLSearchParams(location.search).has('plain'); // add ?plain to the address to see the simple version
  if (!plain) for (const [Kind, o] of tries) {
    const canvas = document.createElement('canvas'); canvas.addEventListener('webglcontextcreationerror', e => { if (e.statusMessage) why.push(e.statusMessage); });
    try { gl = new Kind({ canvas, ...o }); break; } catch (e) { why.push(e.message); }
  }
  let again = 9; try { again = +sessionStorage.getItem('rustbird-3d') || 0; sessionStorage.setItem('rustbird-3d', gl ? 0 : again + 1); } catch (e) {}
  if (!gl && window.FlatRenderer && (again || plain || !window.WebGLRenderingContext)) try { gl = new FlatRenderer(); FlatRenderer.lighten(); } catch (e) { gl = null; why.push(e.message); } // no 3D here: draw it the plain way
  if (!gl) {
    const off = !window.WebGLRenderingContext;
    if (!off && again < 2) { $('play').textContent = 'Starting 3D, one moment…'; setTimeout(() => location.reload(), 1500); }
    else {
      $('play').textContent = '3D could not start'; $('friends').hidden = $('setb').hidden = $('badgeb').hidden = $('titleb').hidden = true; $('no3d').hidden = false;
      $('no3dwhy').textContent = off ? '3D graphics are switched off on this device. Lockdown Mode does this, and so can a school or parent setup.' : 'This device has 3D graphics but would not start them. Close your other tabs and apps, restart the device, then open this page again.';
      const v = /(?:Version|CriOS|Chrome|Firefox)\/[\d.]+/.exec(navigator.userAgent); $('no3dcode').textContent = `Code: ${off ? 'off' : 'on'}, ${window.WebGL2RenderingContext ? 'gl2' : 'gl1'}, ${v ? v[0] : 'unknown browser'}, ${[...new Set(why)].join(' / ').slice(0, 140)}`;
    }
    throw new Error('3D could not start: ' + why.join(' / '));
  }
}
const plainer = !!gl.flat;
gl.setPixelRatio(lite && !plainer ? Math.min(devicePixelRatio, (low ? 960 : 1440) / innerWidth) : ultra && !plainer ? Math.min(2, Math.max(1.5, devicePixelRatio)) : Math.min(devicePixelRatio, tesla || nintendo ? 1 : touch ? 1.5 : 1.75));
gl.shadowMap.enabled = !low; gl.shadowMap.type = THREE.PCFSoftShadowMap;
$('stage').append(gl.domElement);
const cam = new THREE.PerspectiveCamera(65, 1, .1, 4200); scene.add(cam);
const fit = () => { const w = $('stage').clientWidth || 1, h = $('stage').clientHeight || 1; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
const ro = window.ResizeObserver ? new ResizeObserver(fit) : null; if (ro) ro.observe($('stage')); addEventListener('resize', fit);
if (plainer) $('gfx').parentNode.hidden = true;
const haze = plainer ? 1700 : [1150, 1400, 1700, 2300][Q]; scene.fog = new THREE.Fog(0xffffff, haze * .15, haze);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7560, .7), sun = new THREE.DirectionalLight(0xffffff, 1);
sun.castShadow = !low; sun.shadow.mapSize.setScalar(ultra ? Math.min(4096, gl.capabilities.maxTextureSize) : touch || weak || lite ? 1024 : 2048); sun.shadow.bias = -.0006;
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 500 });
scene.add(hemi, sun, sun.target);
const lamp = new THREE.SpotLight(0xffe6b0, 0, 130, .5, .6, 1); if (!lite) scene.add(lamp, lamp.target);

const sky = new THREE.Mesh(new THREE.SphereGeometry(3600, 24, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, d: { value: V(0, 1, 0) }, g: { value: new THREE.Color() } },
  vertexShader: 'varying vec3 h;void main(){h=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'uniform vec3 a,b,d,g;varying vec3 h;void main(){vec3 n=normalize(h);float s=max(dot(n,d),0.);vec3 c=mix(b,a,pow(clamp(n.y*1.4,0.,1.),.55));c+=g*(pow(s,6.)*.16+pow(s,60.)*.3+pow(s,700.)*.8)*(1.-.4*clamp(n.y*2.,0.,1.));c+=fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.)/255.;gl_FragColor=vec4(c,1.);}'
}));
sky.frustumCulled = false; scene.add(sky);
const disc = new THREE.Mesh(new THREE.CircleGeometry(150, 32), new THREE.MeshBasicMaterial({ color: 0xffe2a0, fog: false })); scene.add(disc);

/* ---------- surfaces: every texture is made here, nothing is downloaded ---------- */
const TN = {}, tn = (u, v, fx, fy = fx, s = 0) => { // noise that repeats without a seam
  const k = fx + ',' + fy + ',' + s, t = TN[k] || (TN[k] = Float32Array.from({ length: fx * fy }, (_, i) => { const q = Math.sin(i * 91.7 + s * 47.3 + fx) * 43758.5453; return q - Math.floor(q); }));
  const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b), i0 = i % fx, i1 = (i + 1) % fx, j0 = j % fy * fx, j1 = (j + 1) % fy * fx;
  return lerp(lerp(t[i0 + j0], t[i1 + j0], p), lerp(t[i0 + j1], t[i1 + j1], p), q);
};
const fb = (u, v, f, s = 0) => tn(u, v, f, f, s) * .5 + tn(u, v, f * 2, f * 2, s) * .27 + tn(u, v, f * 4, f * 4, s) * .15 + tn(u, v, f * 8, f * 8, s) * .08;
const line = (x, w) => { x -= Math.floor(x); return smooth(0, w, Math.min(x, 1 - x)); }; // 0 on whole numbers, 1 away from them
// each gives [brightness, height, rust or moss amount]; s = metres per repeat, b = bump depth, r = roughness, m = metalness
const KINDS = {
  plain: { s: 1.5, b: .006, r: .75, f: (u, v) => { const n = fb(u, v, 6); return [.86 + n * .28, n]; } },
  skin: { s: .5, b: .002, r: .6, f: (u, v) => { const n = fb(u, v, 6); return [.92 + n * .16, n]; } },
  cloth: { s: .7, b: .012, r: .95, f: (u, v) => { const n = fb(u, v, 3), w = Math.sin(u * 402) * Math.sin(v * 402); return [.66 + n * .6 + w * .06, n + w * .06]; } },
  wood: { s: 1.7, b: .02, r: .85, f: (u, v) => { const p = Math.floor(u * 6), g = tn(u, v, 128, 5, 1) * .6 + tn(u, v, 48, 3, 2) * .4, e = line(u * 6, .06), t = tn(p / 6 + .01, .5, 6, 1, 3); return [(.55 + g * .5 + t * .3) * (.35 + .65 * e), e * .8 + g * .3]; } },
  bark: { s: 1.6, b: .09, r: 1, f: (u, v) => { const g = tn(u, v, 20, 5, 1) * .6 + tn(u, v, 48, 12, 2) * .4; return [.45 + g * .95, g]; } },
  metal: { s: 2, b: .008, r: .42, m: .35, f: (u, v) => { const e = Math.min(line(u, .012), line(v, .012)), n = fb(u, v, 4, 1), ru = u * 16 % 1 - .5, rv = v * 16 % 1 - .5, near = Math.min(u % 1, 1 - u, v % 1, 1 - v) < .06, rivet = near && Math.hypot(ru, rv) < .22 ? 1 : 0, sc = tn(u, v, 4, 160, 5) > .86 ? .1 : 0; return [(.82 + n * .3 + sc) * (.5 + .5 * e), e + rivet * .8, smooth(.62, .8, n)]; } },
  tin: { s: 2.4, b: .07, r: .5, m: .3, f: (u, v) => { const w = Math.sin(u * Math.PI * 16) * .5 + .5, n = fb(u, v, 4, 2), e = line(v * 2, .01); return [(.72 + w * .2 + n * .25) * (.6 + .4 * e), w, smooth(.55, .75, n)]; } },
  fabric: { s: 2.4, b: .02, r: .7, f: (u, v) => { const rib = 1 - line(u * 5, .16), n = fb(u, v, 4, 3), w = Math.sin(u * 900) * Math.sin(v * 900); return [.84 + n * .3 - rib * .07 + w * .03, rib * .7 + n * .2, smooth(.6, .85, n) * .5]; } },
  brick: { s: 2, b: .03, r: .95, f: (u, v) => { const r = Math.floor(v * 12), x = u * 5 + (r % 2) * .5, e = Math.min(line(v * 12, .13), line(x, .06)), t = tn((Math.floor(x) % 5) / 5 + .01, r / 12 + .01, 5, 12, 4), n = fb(u, v, 12, 1); return [lerp(.92, .68 + t * .2 + n * .3, e), e * .8 + n * .3]; } },
  plaster: { s: 4.5, b: .02, r: .95, f: (u, v) => { const n = fb(u, v, 4, 2), d = tn(u, v, 24, 3, 6), c = Math.abs(fb(u, v, 5, 9) - .5) < .006 ? 1 : 0; return [.76 + n * .34 + d * .1 - c * .2, n - c * .6]; } },
  concrete: { s: 6, b: .02, r: .9, f: (u, v) => { const n = fb(u, v, 5, 1), g = tn(u, v, 200, 200, 2), c = Math.abs(fb(u, v, 2, 8) - .62) < .004 ? 1 : 0; return [.7 + n * .4 + g * .16 - c * .13, g * .4 + n * .3 - c * .3]; } },
  dirt: { s: 5, b: .06, r: 1, f: (u, v) => { const n = fb(u, v, 5, 4), g = fb(u, v, 32, 2); return [.55 + n * .5 + g * .4, n * .6 + g * .6]; } },
  shingle: { s: 2.4, b: .05, r: .9, f: (u, v) => { const r = Math.floor(v * 8), x = u * 7 + (r % 2) * .5, e = line(x, .05), y = v * 8 % 1, t = tn((Math.floor(x) % 7) / 7 + .01, r / 8 + .01, 7, 8, 4), n = fb(u, v, 12, 1); return [(.55 + t * .4 + n * .3) * (.45 + .55 * e) * (.7 + .3 * smooth(0, .2, y)), (1 - y) * .8 * e + n * .2]; } },
  hay: { s: 1.2, b: .05, r: 1, f: (u, v) => { const g = tn(u, v, 10, 110, 1) * .5 + tn(u, v, 110, 14, 2) * .5; return [.45 + g * 1.05, g]; } },
  sack: { s: 1.5, b: .1, r: 1, f: (u, v) => { const r = Math.floor(v * 5), x = u * 2 + (r % 2) * .5, e = Math.min(line(v * 5, .4), line(x, .16)), n = fb(u, v, 8, 1), w = Math.sin(u * 400) * Math.sin(v * 400); return [(.45 + n * .3 + e * .5) + w * .04, Math.sqrt(e)]; } },
  facade: { s: 13, b: .12, r: .7, f: (u, v) => { const x = u * 4 % 1, y = v * 4 % 1, n = fb(u, v, 6, 1), i = x > .24 && x < .76 && y > .22 && y < .8, fr = i && (x < .29 || x > .71 || y < .27 || y > .75 || Math.abs(x - .5) < .02); return i ? [fr ? 1.05 : .24 + .16 * tn(Math.floor(u * 4) / 4 + .01, Math.floor(v * 4) / 4 + .01, 4, 4, 3) + y * .1, fr ? .5 : 0] : [.78 + n * .3 - (y > .8 && y < .84 ? .15 : 0), 1]; } },
  grass: { s: 3, b: .1, r: 1, f: (u, v) => { const g = fb((u + v) % 1, (v - u + 1) % 1, 16, 1) * .5 + fb(u, v, 28, 2) * .5, n = fb(u, v, 5, 4); return [.38 + g * .8 + n * .42, g]; } },
  rock: { s: 14, b: .7, r: .95, f: (u, v) => { const n = fb(u, v, 4, 7), r = 1 - Math.abs(fb(u, v, 5, 3) * 2 - 1), l = tn(u, v, 3, 30, 2); return [.4 + n * .5 + l * .25 + smooth(.8, 1, r) * -.25 + .15, n + l * .3 - smooth(.85, 1, r) * .4]; } }
};
const surface = k => {
  const K = KINDS[k]; if (K.t) return K.t; const N = lite || plainer ? 256 : 512, a = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const [l, h, w = 0] = K.f(i / N, j / N), o = (j * N + i) * 4; a[o] = clamp(lerp(l, .72, w * .6) * 127, 0, 255); a[o + 1] = clamp(lerp(l, .42, w * .6) * 127, 0, 255); a[o + 2] = clamp(lerp(l, .27, w * .6) * 127, 0, 255); a[o + 3] = clamp(h * 200, 0, 255); }
  if (lite && !plainer) { const c = new Uint8Array(a), at = (i, j) => c[((j + N) % N * N + (i + N) % N) * 4 + 3]; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (j * N + i) * 4, s = clamp(1 + (at(i, j) * 2 - at(i - 1, j + 1) - at(i - 2, j + 2)) * (k === 'concrete' ? .0011 : k === 'plaster' || k === 'dirt' ? .002 : .0036), .7, 1.25); for (let n = 0; n < 3; n++) a[o + n] = clamp(c[o + n] * s, 0, 255); } } // no bumps at this level, so paint their shading on
  const t = K.t = new THREE.DataTexture(a, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = Math.min([2, 4, 8, 16][Q], gl.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t;
};
const PERT = 'vec3 pert(vec3 p,vec3 n,vec2 d){vec3 x=dFdx(p),y=dFdy(p),a=cross(y,n),b=cross(n,x);float t=dot(x,a);return normalize(abs(t)*n-sign(t)*(d.x*a+d.y*b));}\n';
const TRIV = 'vLN=normal;vec3 sc=vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));\n#ifdef USE_INSTANCING\nsc*=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));\n#endif\nvLP=position*sc;';
function dressUp(m, k, big) { // lay the texture on from three sides, at real size, whatever the shape
  const K = KINDS[k]; m.userData.kind = k; m.extensions = { derivatives: true };
  if (lite) {
    m.onBeforeCompile = s => {
      s.uniforms.tx = { value: surface(k) }; s.uniforms.ts = { value: 1 / K.s };
      s.vertexShader = (big ? 'attribute vec3 lp,ln;' : '') + 'varying vec3 vLP,vLN;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (big ? 'vLP=lp;vLN=ln;' : TRIV));
      s.fragmentShader = 'uniform sampler2D tx;uniform float ts;varying vec3 vLP,vLN;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nvec3 tw=abs(vLN);diffuseColor.rgb*=texture2D(tx,ts*(tw.y>tw.x&&tw.y>tw.z?vLP.xz:tw.x>tw.z?vLP.zy:vLP.xy)).rgb*2.;');
    };
    m.customProgramCacheKey = () => big ? 'lowbig' : 'low'; return m;
  }
  m.onBeforeCompile = s => {
    s.uniforms.tx = { value: surface(k) }; s.uniforms.ts = { value: 1 / K.s }; s.uniforms.tb = { value: K.b };
    s.vertexShader = (big ? 'attribute vec3 lp,ln;' : '') + 'varying vec3 vLP,vLN;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (big ? 'vLP=lp;vLN=ln;' : TRIV));
    s.fragmentShader = 'uniform sampler2D tx;uniform float ts,tb;varying vec3 vLP,vLN;\n' + PERT + s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 tw=pow(abs(normalize(vLN)),vec3(6.));tw/=tw.x+tw.y+tw.z;vec3 q=vLP*ts;vec4 tt=texture2D(tx,q.zy)*tw.x+texture2D(tx,q.xz)*tw.y+texture2D(tx,q.xy)*tw.z;float gr=texture2D(tx,vec2(q.x+q.z,q.y+q.z*.37)*.137,2.).g;diffuseColor.rgb*=tt.rgb*(1.55+gr*.9);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=pert(-vViewPosition,normal,vec2(dFdx(tt.a),dFdy(tt.a))*tb);');
  };
  m.customProgramCacheKey = () => big ? 'tribig' : 'tri'; return m;
}
const soft = c => { const q = new THREE.Color(c), h = q.getHSL({}); return q.setHSL(h.h, h.s * .74, h.l * .96); }; // real paint is duller than toy paint
const KIND = {}; for (const [k, l] of Object.entries({
  wood: [0x7a5a42, 0x8a5632, 0x9a6b3f, 0x6b4a33, 0x4a3a32, 0x5b4a3a, 0x5b3a26, 0xc58f52, 0x7a4a2a, 0xd39b2e], sack: [0xb5a27a, 0xa6936b], hay: [0xd9b04a], concrete: [0x4a4745, 0xf1e7d0, 0x6d645b, 0x6d7a7c], dirt: [0xb08a5a, 0x967247],
  metal: [0x5a5f48, 0x2f2a27, 0xa8482f, 0x3f6f8c, 0x2b2522, 0x2a2a2a, 0x8f9aa3, 0x5c646b, 0x4a4f57, 0x3c4148, 0x8c2f22, 0x55663a, 0x77706a, 0x8c9a8a, 0x3d4247, 0x555b61], cloth: [0xf0683a]
})) l.forEach(c => { KIND[c] = k; });
const mats = {};
const mat = (c, e, k) => { k = k || KIND[c] || 'plain'; const id = c + '_' + (e || 0) + '_' + k; return mats[id] || (mats[id] = dressUp(litMat({ color: soft(c), emissive: e || 0, roughness: KINDS[k].r, metalness: KINDS[k].m || 0 }), k)); };
const vmat = k => mats['v' + k] || (mats['v' + k] = dressUp(litMat({ vertexColors: true, roughness: KINDS[k].r, metalness: KINDS[k].m || 0 }), k));

/* ---------- shapes ---------- */
const cube = new THREE.BoxGeometry(1, 1, 1), tube = new THREE.CylinderGeometry(.5, .5, 1, low ? 10 : 18), ball = low ? new THREE.SphereGeometry(.5, 10, 7) : new THREE.SphereGeometry(.5, 18, 14), puffy = low ? new THREE.SphereGeometry(.5, 7, 5) : ball, rboxes = {};
function rbox(w, h, d, r = Math.min(w, h, d) * .16) { // a box with softened edges
  if (plainer || low) { const id = [w, h, d].map(v => v.toFixed(3)).join(); return rboxes[id] || (rboxes[id] = new THREE.BoxGeometry(w, h, d)); }
  const id = [w, h, d, r].map(v => v.toFixed(3)).join(); if (rboxes[id]) return rboxes[id];
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3), p = g.attributes.position, n = g.attributes.normal, H = [w / 2, h / 2, d / 2], v = [0, 0, 0], o = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    [p.getX(i), p.getY(i), p.getZ(i)].forEach((c, a) => { const s = Math.sign(c); v[a] = s * (H[a] - r); o[a] = Math.abs(c) > .4 ? s : 0; });
    const l = Math.hypot(...o); n.setXYZ(i, o[0] / l, o[1] / l, o[2] / l); p.setXYZ(i, v[0] + o[0] / l * r, v[1] + o[1] / l * r, v[2] + o[2] / l * r);
  }
  return rboxes[id] = g;
}
function box(g, w, h, d, x, y, z, c, e, k) {
  const small = Math.max(w, h, d) < 8 && Math.min(w, h, d) > .07, m = new THREE.Mesh(small ? rbox(w, h, d, Math.min(.07, Math.min(w, h, d) * .2)) : cube, mat(c, e, k));
  if (!small) m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m;
}
const as = (m, geo, w, h, d) => { m.geometry = geo; m.scale.set(w, h, d); return m; }; // swap a box for a round shape of the same size
function loft(secs, n = 22) { // skin over a row of ovals: [z, y, half width, half height, squareness]
  if (plainer || low) n = Math.max(8, Math.round(n * .4));
  const pos = [], ix = [];
  secs.forEach(([z, y, rx, ry, p = 2]) => { for (let i = 0; i < n; i++) { const a = i / n * 6.28319, c = Math.cos(a), s = Math.sin(a); pos.push(Math.sign(c) * Math.abs(c) ** (2 / p) * rx, y + Math.sign(s) * Math.abs(s) ** (2 / p) * ry, z); } });
  for (let k = 0; k < secs.length - 1; k++) for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n; ix.push(a, b, a + n, b, b + n, a + n); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
const at = (g, x, y, z, c, o = {}) => { g = g.clone(); if (o.s) g.scale(...o.s); if (o.r) { g.rotateX(o.r[0]); g.rotateY(o.r[1]); g.rotateZ(o.r[2]); } g.translate(x, y, z); return { g, c }; };
function bake(list) { // many shapes into one, each keeping its own colour
  const p = [], n = [], c = [], q = new THREE.Color();
  for (const it of list) { const g = it.g.index ? it.g.toNonIndexed() : it.g, a = g.attributes.position; for (let i = 0; i < a.count; i++) { const t = i - i % 3, mid = (a.getX(t) + a.getX(t + 1) + a.getX(t + 2)) / 3; p.push(a.getX(i), a.getY(i), a.getZ(i)); n.push(g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i)); q.copy(soft(typeof it.c === 'function' ? it.c(a.getX(i), a.getY(i), a.getZ(i), mid) : it.c)); c.push(q.r, q.g, q.b); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g;
}
const solid = (p, k, list) => { const m = new THREE.Mesh(Array.isArray(list) ? bake(list) : list, vmat(k)); m.castShadow = m.receiveShadow = true; p.add(m); return m; };
function paint(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t; }
const blob = (g, x, y, r, a, c = '255,255,255') => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${c},${a})`); q.addColorStop(.5, `rgba(${c},${a * .45})`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); };
// Safari garbles the colour of nearly clear pixels when it copies a canvas, so hand smoke and clouds over as plain numbers
const rawTex = t => { const c = t.image, w = c.width, h = c.height, s = c.getContext('2d').getImageData(0, 0, w, h).data, d = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4, a = s[i + 3]; d[o] = d[o + 1] = d[o + 2] = a < 24 ? 235 : s[i]; d[o + 3] = a; } const q = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); q.magFilter = THREE.LinearFilter; q.minFilter = THREE.LinearMipmapLinearFilter; q.generateMipmaps = true; q.needsUpdate = true; return q; };
const puffT = [0, 1, 2].map(() => rawTex(paint(128, 128, g => { for (let i = 0; i < 26; i++) { const a = R(6.28), d = R(34); const l = Math.round(R(165, 255)); blob(g, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, R(12, 28), .5, `${l},${l},${l}`); } })));
const cloudT = [0, 1, 2].map(() => rawTex(paint(512, 256, g => { for (let i = 0; i < 150; i++) { const x = 256 + (R() + R() - 1) * 190, k = 1 - Math.abs(x - 256) / 230, y = 178 - R(110) * k; const l = Math.round(lerp(175, 255, clamp((190 - y) / 90 + R(-.15, .15), 0, 1))); blob(g, x, y, R(18, 46) * (.5 + k * .6), .34, `${l},${l},${Math.min(255, l + 6)}`); } })));
const puffM = (o = {}) => new THREE.SpriteMaterial({ map: puffT[Math.floor(R(3))], transparent: true, depthWrite: false, rotation: R(6), ...o });

/* ---------- terrain ---------- */
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};
const CELL = 50, NX = 41, Z0 = 1500, NZ = Math.round((Z0 + END + 1500) / CELL) + 1, WATER = -9;
const bio = z => clamp(-z / LEG, 0, LAST);
function raw(x, z) {
  const ax = Math.abs(x) / 1000, b = bio(z);
  let h = (noise(x / 270 + 9 + off, z / 270) * .7 + noise(x / 95 + off, z / 95 + 5) * .3 - dips) * 62 * hilly;
  if (Math.round(b) === 2) h = lerp(h, Math.round(h / 14) * 14 + 4, .8) * 1.25;
  h += smooth(.42, 1, ax) * (110 + 190 * noise(x / 170 + off, z / 210 + 40));
  for (const f of FIELDS) {
    const w = f.kind === 'city' ? 330 : 170, k = Math.max(smooth(w, w + 170, Math.abs(x - f.x)), smooth(330, 520, Math.abs(z - f.z)));
    h *= k;
  }
  for (const f of TOWNS) h *= Math.max(smooth(88, 190, Math.abs(x - f.x)), smooth(map ? 240 : 200, map ? 370 : 330, Math.abs(z - f.z)));
  if (map) for (const f of SITES) { // no hills in the way when you come in to land
    const dz = Math.abs(z - f.z), dx = Math.abs(x - f.x); if (dz > 1000 || dx > 260) continue;
    h = Math.min(h, Math.max(0, dz - f.hl - 80) * .05 + (smooth(70, 260, dx) + smooth(650, 1000, dz)) * 300);
  }
  return h;
}
const H = new Float32Array(NX * NZ);
const shape = () => { for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) H[j * NX + i] = raw(i * CELL - 1000, Z0 - j * CELL); };
shape();
function ground(x, z) {
  if (x > 1500) return 0; // dungeon floors
  const u = clamp((x + 1000) / CELL, 0, NX - 1.001), v = clamp((Z0 - z) / CELL, 0, NZ - 1.001), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
  const a = H[j * NX + i], b = H[j * NX + i + 1], c = H[(j + 1) * NX + i], d = H[(j + 1) * NX + i + 1];
  return f + g < 1 ? a + (b - a) * f + (c - a) * g : d + (c - d) * (1 - f) + (b - d) * (1 - g);
}
const LAND = [0x7d8f49, 0x52683f, 0xb5764f, 0x625a52, 0xdde3e6, 0x74904f, 0x74904f].map(c => new THREE.Color(c));
const ALT = [0xb39f58, 0x445a38, 0x9e5c3c, 0x4c4540, 0xc6d0d6, 0x99a35c, 0x8a9c5a].map(c => new THREE.Color(c));
const ROCK = new THREE.Color(0x86796e), SNOW = new THREE.Color(0xf4f6f6), SAND = new THREE.Color(0xd9c48e);
const world = new THREE.Group(); scene.add(world);
const slices = [], trees = [], seen = new THREE.Frustum(); // seen: what the camera can see
const terrainMat = litMat({ vertexColors: true, roughness: 1 });
terrainMat.extensions = { derivatives: true };
terrainMat.onBeforeCompile = lite ? s => {
  s.uniforms.gt = { value: surface('dirt') }; s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position;');
  s.fragmentShader = 'uniform sampler2D gt;varying vec3 vW;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=(.42+texture2D(gt,vW.xz/67.).g*.62+texture2D(gt,vW.zx/5.3).g*.5);');
} : s => {
  s.uniforms.gt = { value: surface('grass') }; s.uniforms.dt = { value: surface('dirt') }; s.uniforms.rt = { value: surface('rock') };
  s.vertexShader = 'attribute float lush;varying float vL;varying vec3 vW,vG;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position;vG=normal;vL=lush;');
  s.fragmentShader = 'uniform sampler2D gt,dt,rt;varying float vL;varying vec3 vW,vG;\n' + PERT + s.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
vec3 gn=normalize(vG);float far=smoothstep(12.,95.,length(vViewPosition));
vec4 big=texture2D(dt,vW.xz/173.),mid=texture2D(dt,vW.zx/31.),a=texture2D(gt,vW.xz/3.1),b=texture2D(dt,vW.xz/4.7);
float bare=clamp(1.-vL+smoothstep(.5,.62,mid.g*.5+big.g*.5)*.55,0.,1.);vec4 t=mix(a,b,bare);
diffuseColor.rgb*=mix(vec3(1.),vec3(1.12,.98,.8),bare*vL*.8);
float st=smoothstep(.86,.7,gn.y+(mid.g-.5)*.12);vec3 w=pow(abs(gn),vec3(4.));w/=w.x+w.y+w.z;vec4 r=texture2D(rt,vW.zy/22.)*w.x+texture2D(rt,vW.xz/22.)*w.y+texture2D(rt,vW.xy/22.)*w.z;vec3 v3=vec3(vW.x*.8+vW.y*.6,vW.y*.8-vW.x*.6,vW.z*.8+vW.y*.6);vec4 r2=texture2D(rt,v3.zy/91.)*w.x+texture2D(rt,vW.zx/91.)*w.y+texture2D(rt,v3.xy/91.)*w.z;r=mix(r,r2,.35+.6*smoothstep(60.,420.,length(vViewPosition)));
diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.47,.43,.39),diffuseColor.rgb,.4),st*.85);
diffuseColor.rgb*=mix(mix(t.rgb*2.,vec3(1.),far*.75),r.rgb*2.,st)*(.36+big.g*.75+mid.g*.62);float hh=mix(t.a*.12*(1.-far),r.a*1.6,st);`)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=pert(-vViewPosition,normal,vec2(dFdx(hh),dFdy(hh)));');
};
/* trees: leaf cards around a real trunk */
const leafT = paint(256, 256, g => { for (let i = 0; i < 420; i++) { const a = R(6.28), d = Math.sqrt(R()) * 112, l = Math.round(R(120, 255)); g.fillStyle = `rgb(${l},${l},${Math.round(l * .85)})`; g.save(); g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); g.rotate(R(6.28)); g.beginPath(); g.ellipse(0, 0, R(6, 11), R(3, 5.5), 0, 0, 6.3); g.fill(); g.restore(); } });
const pineT = paint(256, 256, g => { g.lineCap = 'round'; for (let i = 0; i < 900; i++) { const y = R(4, 246), k = 1 - y / 270, x = 128 + R(-1, 1) * 96 * Math.sin(Math.min(1, y / 90) * 1.57) * (.35 + k * .65), l = Math.round(R(95, 235)), s = x < 128 ? -1 : 1; g.strokeStyle = `rgb(${l},${l},${l})`; g.lineWidth = R(2, 4); g.beginPath(); g.moveTo(x, y); g.lineTo(x + s * R(8, 22), y + R(8, 22)); g.stroke(); } g.strokeStyle = '#6b5a48'; g.lineWidth = 6; g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 236); g.stroke(); });
const bladeT = paint(128, 128, g => { for (let i = 0; i < 90; i++) { const x = R(10, 118), l = R(150, 255), t = x + R(-24, 24), h = R(8, 100), gr = g.createLinearGradient(0, h, 0, 128), k = v => `rgb(${Math.round(l * v)},${Math.round(l * v)},${Math.round(l * v * .82)})`; gr.addColorStop(0, k(1)); gr.addColorStop(1, k(.45)); g.fillStyle = gr; g.beginPath(); g.moveTo(x - 1.7, 128); g.quadraticCurveTo(x - .6, 80, t, h); g.quadraticCurveTo(x + 1.6, 80, x + 1.7, 128); g.fill(); } });
function cards(list) { // [centre, right, up, normal]; both sides share one normal, so leaves are lit evenly
  const p = [], n = [], u = [];
  for (const [c, r, a, q] of list) { const P = (i, j) => V(0, 0, 0).copy(c).addScaledVector(r, i).addScaledVector(a, j), k = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (const t of [[0, 1, 2], [0, 2, 3], [2, 1, 0], [3, 2, 0]]) for (const i of t) { const v = P(...k[i]); p.push(v.x, v.y, v.z); n.push(q.x, q.y, q.z); u.push(k[i][0] / 2 + .5, k[i][1] / 2 + .5); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); return g;
}
const leafG = cards(Array.from({ length: 24 }, (_, i) => { const y = 1 - (i + .5) / 12, a = i * 2.4, r = Math.sqrt(1 - y * y), d = V(Math.cos(a) * r, y, Math.sin(a) * r), c = d.clone().multiply(V(2.5, 2.1, 2.5)), t = V(R(-1, 1), R(-.5, .5), R(-1, 1)).normalize(), b = d.clone().multiplyScalar(.6).add(V(R(-1, 1), R(-1, 1), R(-1, 1))).normalize(), x = t.clone().cross(b).normalize(), s = R(1.5, 2.1); return [c, x.clone().multiplyScalar(s), x.clone().cross(b).normalize().multiplyScalar(s), d.clone().add(V(0, .35, 0)).normalize()]; }));
const pineG = cards(Array.from({ length: 58 }, (_, i) => { const k = i / 58, y = -6.4 + k * 12, r = 3.7 * (1 - k) ** .85 + .35, a = i * 2.4, o = V(Math.cos(a), 0, Math.sin(a)), dn = o.clone().multiplyScalar(-r / 2).add(V(0, r * .2, 0)); return [V(o.x * r / 2, y, o.z * r / 2), V(-o.z, 0, o.x).multiplyScalar(r * .42), dn, o.clone().multiplyScalar(.7).add(V(0, .7, 0)).normalize()]; }));
if (plainer || low) { // solid treetops instead of leaf pictures
  const join = l => { const q = bake(l); q.deleteAttribute('color'); return q; };
  leafG.copy(join([at(puffy, 0, .2, 0, 0, { s: [6.4, 5, 6.2] }), at(puffy, 1.6, -1, .8, 0, { s: [4.4, 3.6, 4.4] }), at(puffy, -1.5, -.7, -.9, 0, { s: [4.6, 3.8, 4.4] })]));
  pineG.copy(join([at(new THREE.ConeGeometry(3.5, 6, 7, 1, true), 0, -3.4, 0, 0), at(new THREE.ConeGeometry(2.7, 5.4, 7, 1, true), 0, .2, 0, 0), at(new THREE.ConeGeometry(1.7, 4.6, 7, 1, true), 0, 3.6, 0, 0)]));
}
const limb = (r0, r1, h) => { const g = new THREE.CylinderGeometry(r1, r0, h, low ? 5 : 9, 1); g.translate(0, h / 2, 0); return g; }; // stands on its base
const strip = g => { g.deleteAttribute('color'); g.translate(0, -3, 0); return g; };
const trunkG = [strip(bake([at(limb(.55, .3, 6.5), 0, 0, 0, 0), at(limb(.22, .1, 3), 0, 4.2, 0, 0, { r: [.7, 0, 0] }), at(limb(.2, .1, 3), 0, 4.6, 0, 0, { r: [-.5, 0, .6] })])), strip(bake([at(limb(.42, .08, 13), 0, 0, 0, 0)])),
  strip(bake([at(limb(.55, .5, 5.4), 0, 0, 0, 0), at(ball, 0, 5.4, 0, 0, { s: [1, .9, 1] }), at(limb(.3, .3, 1.2), 0, 2.2, 0, 0, { r: [0, 0, -1.57] }), at(ball, 1.2, 2.2, 0, 0, { s: [.62, .62, .62] }), at(limb(.3, .27, 1.9), 1.2, 2.2, 0, 0), at(ball, 1.2, 4.1, 0, 0, { s: [.55, .55, .55] }), at(limb(.27, .27, 1.1), 0, 3, 0, 0, { r: [0, 0, 1.57] }), at(ball, -1.1, 3, 0, 0, { s: [.55, .55, .55] }), at(limb(.27, .24, 1.3), -1.1, 3, 0, 0), at(ball, -1.1, 4.3, 0, 0, { s: [.49, .49, .49] })])),
  strip(bake([at(limb(.5, .14, 6.2), 0, 0, 0, 0), at(limb(.17, .04, 2.6), 0, 3, 0, 0, { r: [.9, 0, 0] }), at(limb(.15, .04, 2.2), 0, 4, 0, 0, { r: [-.8, 0, .4] }), at(limb(.15, .03, 2), 0, 3.6, 0, 0, { r: [0, 0, 1] })]))];
const leafM = {}, leafMat = (t, c) => leafM[c] || (leafM[c] = new THREE.MeshLambertMaterial(low && !plainer ? { color: new THREE.Color(c).multiplyScalar(.62) } : { map: t, color: c, alphaTest: .42 })), leafD = {}, leafDepth = t => leafD[t.uuid] || (leafD[t.uuid] = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: t, alphaTest: .42 }));
const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), UP = V(0, 1, 0);
const hAt = (i, j) => H[clamp(j, 0, NZ - 1) * NX + clamp(i, 0, NX - 1)];
function growLand() {
for (const s of slices) { world.remove(s.g); s.g.children.forEach(m => { if (m.isInstancedMesh) m.dispose(); else m.geometry.dispose(); }); }
slices.length = trees.length = 0;
for (let s = 0; s < NZ - 1; s += 10) {
  const pos = [], nor = [], col = [], lush = [], ix = [], c = new THREE.Color(), e = Math.min(s + 10, NZ - 1), nn = V(0, 0, 0);
  for (let j = s; j <= e; j++) for (let i = 0; i < NX; i++) {
    const x = i * CELL - 1000, z = Z0 - j * CELL, y = hAt(i, j), b = Math.round(clamp(bio(z) + (hash(i, j) - .5) * .12, 0, LAST));
    c.copy(LAND[b]).lerp(ALT[b], noise(x / 210 + 7 + off, z / 210) > .52 ? .8 : hash(i, j) * .25);
    if (y > 75) c.lerp(ROCK, smooth(75, 120, y)); if (y > 190) c.lerp(SNOW, smooth(190, 230, y)); if (y < WATER + 4) c.lerp(SAND, .8);
    pos.push(x, y, z); nn.set(hAt(i - 1, j) - hAt(i + 1, j), 2 * CELL, hAt(i, j + 1) - hAt(i, j - 1)).normalize(); nor.push(nn.x, nn.y, nn.z); col.push(c.r, c.g, c.b); lush.push([1, .9, .1, .15, 0, 1, 1][b] * (1 - smooth(75, 120, y)));
    if (j < e && i < NX - 1) { const a = (j - s) * NX + i; ix.push(a, a + 1, a + NX, a + NX + 1, a + NX, a + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setIndex(ix);
  for (const [n, a, k] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['lush', lush, 1]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
  const m = new THREE.Mesh(g, terrainMat); m.receiveShadow = true;
  const grp = new THREE.Group(); grp.add(m); world.add(grp);
  const zc = Z0 - (s + 5) * CELL, b = Math.round(bio(zc)); g.computeBoundingBox(); const bb = g.boundingBox.clone(); bb.max.y += 30; slices.push({ g: grp, z: zc, bb });
  // trees, cacti and burnt trunks
  const spots = [];
  for (let k = 0; k < [70, 170, 45, 80, 120, 80, 60][b]; k++) {
    const x = (hash(k + off * 10, s) - .5) * 1300, z = Z0 - s * CELL - hash(k + 50 + off * 10, s) * 500, y = ground(x, z);
    if (y < WATER + 3 || y > 110 || FIELDS.some(f => Math.abs(x - f.x) < (f.kind === 'city' ? 460 : 155) && Math.abs(z - f.z) < 480) || inTown(x, z, 85, 300)) continue;
    spots.push([x, y, z, .8 + hash(k, s + 7) * .8]);
  }
  if (spots.length) {
    const pine = b === 1 || b === 4, shape = b === 2 ? 2 : b === 3 ? 3 : pine ? 1 : 0, tr = new THREE.InstancedMesh(trunkG[shape], mat([0x6f5844, 0x5e4a3a, 0x5d7a4a, 0x2f2a27, 0x59483b, 0x6f5844, 0x6f5844][b], 0, 'bark'), spots.length);
    const lt = pine ? pineT : leafT, cr = b === 3 || b === 2 ? null : new THREE.InstancedMesh(pine ? pineG : leafG, leafMat(lt, [0xb4d078, 0x86ac7c, 0, 0, 0xdfeeee, 0xb0d47c, 0xb0d47d][b]), spots.length);
    spots.forEach(([x, y, z, k], n) => {
      Q4.setFromAxisAngle(UP, n * 1.7);
      tr.setMatrixAt(n, M4.compose(V(x, y + 3 * k - .2, z), Q4, V(k, k, k)));
      if (cr) { cr.setMatrixAt(n, M4.compose(V(x, y + (pine ? 8.5 : 7.5) * k, z), Q4, V(k, k * (.9 + hash(n, 3) * .25), k))); c.setRGB(.75 + hash(n, 5) * .4, .8 + hash(n, 6) * .3, .75 + hash(n, 7) * .3); cr.setColorAt(n, c); }
      trees.push({ x, z, top: y + (cr ? 11 : 6) * k });
    });
    for (const t of [tr, cr]) if (t) { t.frustumCulled = false; t.castShadow = t.receiveShadow = true; grp.add(t); }
    if (cr) { cr.receiveShadow = false; cr.customDepthMaterial = leafDepth(lt); }
  }
}
trees.sort((a, b) => b.z - a.z);
}
growLand();
const waterM = litMat({ color: 0x3d6f7c, roughness: .16, metalness: .15 }), clock = { value: 0 };
waterM.extensions = { derivatives: true };
if (!lite) waterM.onBeforeCompile = s => { s.uniforms.rt = { value: surface('dirt') }; s.uniforms.tm = clock; s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position;'); s.fragmentShader = 'uniform sampler2D rt;uniform float tm;varying vec3 vW;\n' + PERT + s.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nfloat wh=texture2D(rt,vW.xy/19.+tm*.012).a+texture2D(rt,vW.yx/11.-tm*.017).a;normal=pert(-vViewPosition,normal,vec2(dFdx(wh),dFdy(wh))*.5);'); };
const water = new THREE.Mesh(new THREE.PlaneGeometry(2000, END + 3000), waterM);
water.rotation.x = -Math.PI / 2; water.position.set(0, WATER, -END / 2); world.add(water);
const cloudM = cloudT.map(map => new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: .92 }));
for (let i = 0; i < 90; i += low ? 3 : 1) { const s = new THREE.Sprite(cloudM[i % 3]), w = R(130, 300); s.scale.set(w * (i % 2 ? 1 : -1), w * R(.38, .5), 1); s.position.set(R(-950, 950), R(215, 330), 900 - i / 90 * (END + 1800) + R(-60, 60)); scene.add(s); }
/* grass that follows whoever is walking */
const C0 = h => new THREE.Color(h), GN = lite || touch || weak ? 60 : ultra ? 116 : 90, GS = .72, grassG = cards([0, 1.05, 2.1].map(a => [V(0, .42, 0), V(Math.cos(a) * .6, 0, Math.sin(a) * .6), V(0, .46, 0), V(0, 1, 0)])), turf = new THREE.InstancedMesh(grassG, new THREE.MeshLambertMaterial({ map: bladeT, alphaTest: .3 }), GN * GN);
turf.frustumCulled = false; turf.receiveShadow = true; turf.visible = false; scene.add(turf); let turfX = 1e9, turfZ = 1e9;
function growGrass() {
  if (plainer || low || thrift > 1) return;
  const x0 = cam.position.x, z0 = cam.position.z, b = Math.round(bio(z0)), dense = [1.3, 1.2, .16, .12, .14, 1.3, .8][b]; turf.visible = cam.position.y - ground(x0, z0) < 22; if (!turf.visible || Math.hypot(x0 - turfX, z0 - turfZ) < 5) return; turfX = x0; turfZ = z0;
  const f = siteAt(z0), ci = Math.round(x0 / GS), cj = Math.round(z0 / GS), c = new THREE.Color(), base = new THREE.Color(), dry = C0([0, 0, 0xc9a468, 0x8d8070, 0xc9c4a4, 0, 0][b]); let n = 0;
  for (let i = -GN / 2; i < GN / 2; i++) for (let j = -GN / 2; j < GN / 2; j++) {
    const a = ci + i, d = cj + j, h1 = hash(a, d), x = (a + h1 - .5) * GS, z = (d + hash(d, a) - .5) * GS, k = Math.hypot(x - x0, z - z0) / (GN * GS / 2);
    if (k > 1 || hash(a + 9, d) > dense * (.45 + noise(x / 9, z / 9)) || Math.abs(x - f.x) < f.hw + (f.kind === 'town' ? 5 : 1.5) && Math.abs(z - f.z) < f.hl + 2 || (f.pads || []).some(p => Math.abs(x - p[0]) < p[2] && Math.abs(z - p[1]) < p[3])) continue;
    const y = ground(x, z); if (y < WATER + 2 || f.kind === 'city' && Math.abs(z - f.z) < 330 && Math.abs(x - f.x) > 60) continue; const s = (.32 + h1 * .4) * (1 - smooth(.7, 1, k));
    turf.setMatrixAt(n, M4.compose(V(x, y - .04, z), Q4.setFromAxisAngle(UP, h1 * 6), V(s, s, s))); turf.setColorAt(n++, c.copy(base.copy(LAND[b]).lerp(ALT[b], noise(x / 210 + 7 + off, z / 210) > .52 ? .8 : .12).lerp(dry, b > 1 && b < 5 ? .7 : 0)).multiplyScalar(1.3 + hash(a, d + 5) * .4));
  }
  turf.count = n; turf.instanceMatrix.needsUpdate = true; if (turf.instanceColor) turf.instanceColor.needsUpdate = true;
}

/* ---------- people and planes ---------- */
const up = secs => { const g = loft(secs.map(([y, rx, rz, z = 0]) => [y, z, rx, rz]), 16); g.rotateX(-Math.PI / 2); return g; }, bodies = {};
function person(shirt, pants, hat, opt = {}) {
  const g = new THREE.Group(), skin = opt.skin || 0xd6a582, id = [shirt, pants, hat, skin, opt.old].join(), hair = opt.old ? 0xe6e4df : 0x3b2a20, boot = 0x2c211b;
  const B = bodies[id] || (bodies[id] = {
    body: bake([at(up([[.84, .02, .02], [.86, .24, .17], [1.02, .235, .165], [1.2, .27, .185], [1.42, .33, .2], [1.56, .3, .17], [1.65, .13, .1], [1.66, .02, .02]]), 0, 0, 0, shirt), at(up([[.9, .25, .18], [.98, .25, .18]]), 0, 0, 0, 0x2f2119), at(up([[1.58, .16, .13], [1.7, .12, .115]]), 0, 0, 0, shirt), at(rbox(.13, .14, .03), -.14, 1.36, -.19, shirt), at(rbox(.13, .14, .03), .14, 1.36, -.19, shirt), at(rbox(.02, .62, .02), 0, 1.25, -.195, 0x2f2119)]
      .concat(!hat ? [] : opt.skin ? [at(new THREE.SphereGeometry(.262, 16, 8, 0, 6.2832, 0, 1.6), 0, 2.02, .01, hat), at(new THREE.CylinderGeometry(.3, .315, .035, 20), 0, 2.02, .01, hat)] : [at(ball, 0, 2.1, .02, hat, { s: [.47, .28, .5] }), at(tube, 0, 2.06, -.2, hat, { s: [.36, .025, .3], r: [.12, 0, 0] })])),
    head: bake([at(ball, 0, 1.97, 0, skin, { s: [.39, .46, .43] }), at(ball, 0, 1.85, -.045, skin, { s: [.29, .26, .3] }), at(tube, 0, 1.72, .01, skin, { s: [.19, .2, .19] }), at(ball, 0, 1.94, -.22, skin, { s: [.07, .11, .1] }), at(ball, -.2, 1.96, 0, skin, { s: [.05, .12, .08] }), at(ball, .2, 1.96, 0, skin, { s: [.05, .12, .08] }), at(ball, 0, 2.04, .045, hair, { s: [.415, .39, .42] }),
      at(ball, -.08, 1.985, -.19, 0xf4efe8, { s: [.066, .04, .03] }), at(ball, .08, 1.985, -.19, 0xf4efe8, { s: [.066, .04, .03] }), at(ball, -.08, 1.985, -.203, 0x2a1d16, { s: [.032, .036, .015] }), at(ball, .08, 1.985, -.203, 0x2a1d16, { s: [.032, .036, .015] }), at(ball, -.08, 2.025, -.2, hair, { s: [.1, .022, .03] }), at(ball, .08, 2.025, -.2, hair, { s: [.1, .022, .03] }), at(ball, 0, 1.835, -.185, 0x9b5a4a, { s: [.11, .022, .03] })].concat(opt.old ? [at(ball, -.055, 1.87, -.2, hair, { s: [.13, .05, .06], r: [0, 0, .25] }), at(ball, .055, 1.87, -.2, hair, { s: [.13, .05, .06], r: [0, 0, -.25] })] : [])),
    leg: bake([at(up([[-.8, .085, .085], [-.42, .1, .105], [-.1, .135, .14], [.06, .125, .14]]), 0, 0, 0, pants), at(up([[-.92, .1, .11], [-.62, .11, .115]]), 0, 0, 0, boot), at(rbox(.2, .13, .4, .05), 0, -.88, -.08, boot)]),
    arm: bake([at(ball, 0, 0, 0, shirt, { s: [.23, .22, .23] }), at(up([[-.6, .068, .068], [-.3, .08, .08], [0, .105, .105]]), 0, 0, 0, shirt), at(ball, 0, -.67, 0, skin, { s: [.13, .19, .12] })])
  });
  solid(g, 'cloth', B.body); solid(g, 'skin', B.head);
  g.legs = [-1, 1].map(s => { const m = solid(g, 'cloth', B.leg); m.position.set(s * .135, .95, 0); return m; });
  g.arms = [-1, 1].map(s => { const m = solid(g, 'cloth', B.arm); m.position.set(s * .37, 1.52, 0); m.rotation.z = s * .1; return m; });
  if (opt.gun) { g.arms[0].rotation.set(1.42, 0, .5); g.arms[1].rotation.set(1.25, 0, -.12); g.rifle = solid(g, 'metal', rifleG); }
  return g;
}
const rifleG = bake([at(tube, .2, 1.46, -.95, 0x33363a, { s: [.045, .95, .045], r: [1.57, 0, 0] }), at(rbox(.07, .12, .6), .2, 1.42, -.5, 0x6b4a33), at(rbox(.07, .17, .34), .2, 1.4, -.1, 0x6b4a33), at(rbox(.075, .1, .26), .2, 1.45, -.45, 0x33363a)]);
const plane = new THREE.Group(); plane.rotation.order = 'YXZ'; scene.add(plane);
const Y1 = 0xd9a93c, Y2 = 0xbf8f30, RD = 0xa53d28, prop = new THREE.Group(), rips = [];
const wing = (w, ch, th) => { const h = w / 2, s = [[-h, .02, .02], [-h + .05, .5, .5], [-h + .3, .8, .85], [-h + .8, 1, 1], [-h + 1.099, 1, 1], [-h + 1.101, 1, 1], [h - 1.101, 1, 1], [h - 1.099, 1, 1], [h - .8, 1, 1], [h - .3, .8, .85], [h - .05, .5, .5], [h, .02, .02]], g = loft(s.map(([z, a, b]) => [z, 0, ch / 2 * a, th / 2 * b, 2.6]), 20); g.rotateY(Math.PI / 2); return g; };
{
  const p = plane, F = [[-2.55, .1, .8, .8, 2.2], [-1.8, .1, .78, .82, 2.8], [-.4, .1, .75, .82, 3], [1.4, .15, .7, .78, 3], [2.6, .22, .52, .6, 2.8], [4, .3, .33, .42, 2.5], [5.4, .38, .12, .24, 2.2], [5.6, .38, .02, .05, 2]];
  const tip = w => (x, y, z, m) => Math.abs(m) > w / 2 - 1.1 ? RD : Y1;
  solid(p, 'fabric', [at(loft(F, 26), 0, 0, 0, (x, y) => y < -.32 ? RD : Y1), at(loft([[.5, .13, .745, .82, 3], [1.35, .15, .72, .795, 3]], 26), 0, 0, 0, 0x8c9a8a), at(wing(11, 1.9, .2), 0, -.45, -1, tip(11)), at(wing(12.6, 1.9, .2), 0, 2.1, -1.3, tip(12.6)), at(wing(4.4, 1.15, .11), 0, .5, 5, x => x < 0 ? 0x8c9a8a : Y2),
    at(ball, 0, 1.25, 5.05, RD, { s: [.13, 1.95, 1.15] }), at(rbox(.12, 1, .6, .05), 0, .85, 4.75, RD),
    at(rbox(1.5, .225, 1.15, .04), 2.3, 2.1, -1.3, 0x8c9a8a), at(rbox(1.1, .225, .9, .04), -3.4, 2.1, -1.4, 0x7a4a2a), at(rbox(.3, .23, 1.35, .03), -1.7, 2.1, -1.3, 0xc9c9c2), at(rbox(.3, .23, 1.35, .03), 3, -.45, -1, 0xc9c9c2)]);
  const cyl = []; for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; for (let k = 0; k < 4; k++) cyl.push(at(tube, Math.sin(a) * (.42 + k * .1), .1 + Math.cos(a) * (.42 + k * .1), -3.5, k % 2 ? 0x55504b : 0x77706a, { s: [.27, .07, .27], r: [0, 0, -a] })); }
  solid(p, 'metal', [at(new THREE.CylinderGeometry(.99, .84, 1.15, 28, 1, true), 0, .1, -2.95, 0x77706a, { r: [Math.PI / 2, 0, 0] }), at(new THREE.TorusGeometry(.93, .09, 10, 30), 0, .1, -3.55, 0x8b847c), at(tube, 0, .1, -3.2, 0x2a2624, { s: [1.75, .1, 1.75], r: [1.57, 0, 0] }), at(ball, 0, .1, -3.55, 0x5a5550, { s: [.6, .6, .5] }), ...cyl,
    ...[-1, 1].flatMap(s => [at(tube, s * .8, -.55, -2.2, 0x4a3a32, { s: [.17, 1.5, .17], r: [1.57, 0, 0] }), at(tube, s * .62, -1, -1.85, 0x3a3532, { s: [.09, 1.25, .09], r: [-.35, 0, s * .5] }), at(tube, s * .62, -1, -1.35, 0x3a3532, { s: [.09, 1.25, .09], r: [.35, 0, s * .5] })]),
    at(tube, 0, -1.4, -1.6, 0x3a3532, { s: [.09, 2.1, .09], r: [0, 0, 1.57] }), at(tube, 0, -.22, 5.1, 0x3a3532, { s: [.08, .9, .08], r: [.5, 0, 0] })]);
  const wires = []; const rod = (a, b, r, c) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), 6); g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()))); return at(g, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, c); };
  for (const s of [-1, 1]) for (const z of [-1.75, -.6]) { wires.push(rod(V(s * .7, .75, z), V(s * 4.2, 2, z), .012, 0x9a958c), rod(V(s * .7, 2, z), V(s * 4.2, -.4, z), .012, 0x9a958c)); }
  solid(p, 'metal', wires);
  solid(p, 'wood', [-1, 1].flatMap(s => [-1.75, -.6].flatMap(z => [at(rbox(.07, 2.5, .16, .03), s * 4.2, .83, z, 0x6b4630), at(rbox(.06, 1.45, .13, .025), s * .6, 1.45, z, 0x6b4630)])));
  for (const s of [-1, 1]) solid(p, 'plain', [at(new THREE.TorusGeometry(.38, .13, 12, 26), s, -1.4, -1.6, 0x24211f, { r: [0, Math.PI / 2, 0] }), at(tube, s, -1.4, -1.6, 0xa53d28, { s: [.6, .1, .6], r: [0, 0, 1.57] }), at(tube, s, -1.4, -1.6, 0x77706a, { s: [.16, .2, .16], r: [0, 0, 1.57] })]);
  solid(p, 'cloth', [.05, 1.6].flatMap(z => [at(new THREE.TorusGeometry(.42, .07, 10, 26), 0, .92, z, 0x3a2418, { s: [1, 1.15, 1], r: [1.57, 0, 0] }), at(tube, 0, .88, z, 0x15100d, { s: [.8, .06, .92] })]));
  const gl1 = litMat({ color: 0xbfd8dc, roughness: .08, metalness: .2, transparent: true, opacity: .38, side: 2 }); for (const z of [-.62, .95]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(.46, .54, .42, 18, 1, true, Math.PI - .95, 1.9), gl1); m.position.set(0, 1.08, z + .3); p.add(m); }
  const num63 = new THREE.MeshLambertMaterial({ transparent: true, map: paint(128, 128, g => { g.font = '700 92px Barlow,Arial'; g.textAlign = 'center'; g.fillStyle = '#efe3c8'; g.fillText('63', 64, 96); g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 160; i++) g.fillRect(R(128), R(128), R(1, 4), R(1, 3)); }) }); for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), num63); m.position.set(s * .8, .3, -1.2); m.rotation.y = s * Math.PI / 2; p.add(m); }
  prop.position.set(0, .1, -3.95); p.add(prop); solid(prop, 'wood', [at(ball, 0, .82, 0, 0x5b3a26, { s: [.27, 1.7, .09], r: [0, .35, 0] }), at(ball, 0, -.82, 0, 0x5b3a26, { s: [.27, 1.7, .09], r: [0, -.35, 0] }), at(ball, 0, 0, -.05, RD, { s: [.4, .4, .55] })]);
  prop.disc = new THREE.Mesh(new THREE.CircleGeometry(1.7, 32), new THREE.MeshBasicMaterial({ color: 0xd8cfc0, transparent: true, opacity: .16, side: 2, depthWrite: false })); prop.add(prop.disc);
  // holes that open up as the airframe fails
  for (const [x, y, z] of [[-4.6, 2.1, -1.1], [3.9, 2.1, -1.6], [-2.5, -.45, -1], [1.6, 2.1, -.9]]) { const h = as(box(p, 1, .1, 1, x, y, z, 0x1d1512), ball, 1.1, .25, .8); h.visible = false; rips.push(h); }
}
const pilot = person(0x4a5f6e, 0x3a3532, 0x5b3a26); pilot.scale.setScalar(.8); pilot.position.set(0, -.1, .1); plane.add(pilot);
const gramps = person(0x8f4a35, 0x4a5568, 0x4b5d43, { old: 1 }), gramps2 = person(0x8f4a35, 0x4a5568, 0x4b5d43, { old: 1, gun: 1 });
gramps2.scale.setScalar(.8); gramps2.position.set(0, .05, 1.7); plane.add(gramps2); scene.add(gramps);
let jetG;
function jetMesh() {
  const g = new THREE.Group(); g.rotation.order = 'YXZ';
  jetG = jetG || bake([at(loft([[-5.8, 0, .02, .02], [-5.5, 0, .2, .2], [-4.4, 0, .45, .45], [-2, .05, .62, .68], [1.5, .05, .62, .62], [4, .05, .4, .4], [4.1, .05, .3, .3]], 20), 0, 0, 0, (x, y, z) => z < -4.6 ? 0x8c2f22 : 0x59605f), at(wing(9.4, 2.1, .2), 0, 0, .6, x => Math.abs(x) > 3.9 ? 0x8c2f22 : 0x4c5352), at(wing(3.8, 1.2, .12), 0, .2, 3.4, 0x4c5352), at(ball, 0, .95, 3.4, 0x8c2f22, { s: [.14, 2, 1.4] }), at(ball, 0, .62, -1.6, 0x15181c, { s: [.75, .7, 2] })]);
  solid(g, 'metal', jetG); as(box(g, .8, .8, .4, 0, .05, 4.05, 0xff8a3c, 0xff6a20), ball, .6, .6, .5); scene.add(g); return g;
}

/* ---------- airfields ---------- */
const henG = bake([at(ball, 0, .42, .02, 0xefe6d6, { s: [.36, .36, .55] }), at(ball, 0, .55, .27, 0xd9ccb6, { s: [.2, .36, .24], r: [.5, 0, 0] }), at(ball, 0, .64, -.2, 0xefe6d6, { s: [.18, .36, .2], r: [-.3, 0, 0] }), at(ball, 0, .82, -.25, 0xefe6d6, { s: [.17, .17, .19] }), at(ball, 0, .93, -.25, 0xb8322a, { s: [.04, .1, .16] }), at(new THREE.ConeGeometry(.035, .1, 6), 0, .81, -.38, 0xd99a2e, { r: [-1.57, 0, 0] }), at(tube, -.07, .12, 0, 0xd99a2e, { s: [.03, .26, .03] }), at(tube, .07, .12, 0, 0xd99a2e, { s: [.03, .26, .03] })]);
const drumG = bake([at(tube, 0, 0, 0, 0, { s: [.96, 1, .96] }), ...[-.48, -.17, .17, .48].map(y => at(tube, 0, y, 0, 0, { s: [1.02, .035, 1.02] }))]);
const gearG = bake([at(new THREE.TorusGeometry(.13, .05, 8, 20), 0, 0, 0, 0), ...Array.from({ length: 8 }, (_, i) => at(rbox(.07, .07, .09), Math.cos(i * .785) * .19, Math.sin(i * .785) * .19, 0, 0, { r: [0, 0, 0] }))]);
function relic(g, type) {
  const c = thing(type).col, rod = (r, l, x, y, z, c, k) => { const m = as(box(g, .1, .1, .1, x, y, z, c, 0, k), tube, r, l, r); m.rotation.x = Math.PI / 2; return m; };
  if (type === 'fuel') { box(g, .6, .72, .3, 0, .36, 0, 0xa8482f); for (const k of [-.2, 0, .2]) as(box(g, .05, .05, .24, k, .8, 0, 0x7a2f20), tube, .045, .24, .045).rotation.x = Math.PI / 2; box(g, .5, .05, .05, 0, .8, 0, 0x7a2f20); as(box(g, .1, .12, .1, .24, .76, 0, 0x2a2a2a), tube, .12, .12, .12); for (const s of [-1, 1]) for (const q of [-1, 1]) box(g, .56, .045, .03, 0, .36, s * .15, 0x8a3a28, 0, 'metal').rotation.z = q * .75; }
  else if (type === 'art') { const b = box(g, 1.1, .8, .08, 0, .45, 0, 0xd39b2e); b.rotation.x = -.2; const b2 = box(g, .9, .6, .1, 0, .45, 0, c); b2.rotation.x = -.2; }
  else if (type === 'gold') box(g, .55, .2, .28, 0, .1, 0, c, 0x6b4a00);
  else if (type === 'med') { c && 0; box(g, .55, .35, .4, 0, .18, 0, c); box(g, .3, .36, .1, 0, .19, 0, 0xd8392b); box(g, .1, .36, .3, 0, .19, 0, 0xd8392b); }
  else if (type === 'parts') { box(g, .7, .3, .45, 0, .15, 0, 0x9a6b3f); as(box(g, .3, .3, .3, -.15, .36, 0, c), tube, .3, .3, .3); as(box(g, .3, .3, .3, .17, .34, .05, 0x5c646b), gearG, 1, 1, 1).rotation.x = 1.2; }
  else if (type === 'watch') { as(box(g, .3, .1, .3, 0, .06, 0, c, 0x4a3300), tube, .3, .08, .3); as(box(g, .3, .1, .3, 0, .1, 0, 0xf4efe0), tube, .24, .03, .24); box(g, .13, .08, .7, 0, .04, 0, 0x7a4a2a); }
  else if (type === 'radio') { box(g, .7, .46, .3, 0, .23, 0, 0x8a5632); as(box(g, .3, .3, .1, -.14, .24, -.15, 0x1d1512, 0, 'cloth'), tube, .3, .05, .3).rotation.x = Math.PI / 2; for (const k of [.13, .26]) as(box(g, .1, .1, .1, k, .15, -.16, 0xd9b04a, 0, 'metal'), tube, .08, .05, .08).rotation.x = Math.PI / 2; box(g, .22, .09, .02, .19, .32, -.15, 0xf0dca0, 0x403010); as(box(g, .1, .1, .1, .28, .68, .08, 0x8f9aa3), tube, .015, .5, .015); }
  else if (type === 'safe') { box(g, .8, .9, .7, 0, .45, 0, c, 0, 'metal'); box(g, .66, .74, .06, 0, .46, -.36, 0x5c646b); as(box(g, .1, .1, .1, .12, .5, -.42, 0xd9b04a, 0, 'metal'), tube, .2, .06, .2).rotation.x = Math.PI / 2; box(g, .05, .2, .05, -.2, .5, -.42, 0x8f9aa3); }
  else if (type === 'cash') box(g, .45, .14, .25, 0, .07, 0, c);
  else if (type === 'medkit') { box(g, .7, .5, .34, 0, .25, 0, c); box(g, .34, .1, .36, 0, .27, 0, 0xffffff); box(g, .1, .34, .36, 0, .27, 0, 0xffffff); box(g, .26, .07, .08, 0, .55, 0, 0x3d4247); }
  else if (type === 'nade') { as(box(g, .3, .3, .3, 0, .2, 0, c), ball, .3, .38, .3); as(box(g, .1, .1, .1, 0, .41, 0, 0x8f9aa3), tube, .1, .1, .1); box(g, .05, .24, .03, .1, .32, 0, 0x8f9aa3).rotation.z = -.35; }
  else if (type === 'coffee') { as(box(g, .3, .3, .3, 0, .18, 0, c), tube, .28, .34, .28); as(box(g, .3, .3, .3, 0, .345, 0, 0x4a2a18), tube, .24, .02, .24); box(g, .05, .2, .05, .2, .18, 0, c); }
  else if (type === 'medal') { box(g, .16, .05, .34, 0, .05, .2, 0xb3362a, 0, 'cloth'); as(box(g, .3, .1, .3, 0, .06, -.08, c, 0x5a3c00), tube, .32, .06, .32); }
  else if (type === 'ruby') { const m = as(box(g, .3, .3, .3, 0, .22, 0, c, 0x5c0014), ball, .3, .4, .3); m.geometry = gemG; }
  else if (type === 'crown') { as(box(g, .4, .4, .4, 0, .1, 0, c, 0x6b4a00), tube, .46, .16, .46); for (let i = 0; i < 6; i++) { const a = i * 1.047; box(g, .1, .24, .05, Math.sin(a) * .21, .24, Math.cos(a) * .21, c, 0x6b4a00).rotation.y = a; as(box(g, .1, .1, .1, Math.sin(a) * .21, .39, Math.cos(a) * .21, i % 2 ? 0xd81f3c : 0x4fa3d8, i % 2 ? 0x5c0014 : 0x0a3050), ball, .07, .07, .07); } }
  else if (type === 'rocket') { as(box(g, .4, .7, .4, 0, .36, 0, c), tube, .42, .7, .42); as(box(g, .4, .1, .4, 0, .5, 0, 0xffe27a, 0x604800), tube, .435, .1, .435); as(box(g, .1, .1, .1, 0, .76, 0, 0x8f9aa3), tube, .16, .12, .16); }
  else if (type === 'goldkit') { box(g, .8, .36, .4, 0, .18, 0, c, 0x6b4a00); box(g, .82, .04, .42, 0, .25, 0, 0xb98a22); box(g, .36, .06, .07, 0, .46, 0, 0xb98a22); for (const s of [-1, 1]) box(g, .05, .1, .07, s * .16, .4, 0, 0xb98a22); }
  else if (type === 'chest') { box(g, 1.3, .6, .8, 0, .3, 0, c); const l = as(box(g, .8, 1.3, .8, 0, .6, 0, 0x8a5632), tube, .8, 1.3, .7); l.rotation.z = Math.PI / 2; for (const s of [-.5, 0, .5]) { box(g, .1, .62, .84, s, .31, 0, 0xd9b04a, 0, 'metal'); const q = as(box(g, .8, .1, .8, s, .6, 0, 0xd9b04a, 0, 'metal'), tube, .84, .1, .74); q.rotation.z = Math.PI / 2; } box(g, .22, .26, .1, 0, .55, -.42, 0xf5c543, 0x6b4a00); }
  else if (type === 'wrench') { box(g, .07, .05, .6, 0, .06, 0, c); for (const s of [-1, 1]) box(g, .07, .05, .2, s * .08, .06, -.36, c).rotation.y = s * .3; }
  else if (type === 'pistol' || type === 'goldgun') { rod(.06, .34, 0, .1, -.16, c, 'metal'); rod(.13, .14, 0, .08, .02, type === 'pistol' ? 0x4a4e53 : 0xb98a22, 'metal'); box(g, .07, .2, .1, 0, .02, .16, type === 'pistol' ? 0x5b3a26 : 0xfff1d6).rotation.x = .5; }
  else if (type === 'sabre') { const m = box(g, .025, .07, .95, 0, .08, -.3, c, 0x20262a, 'metal'); m.rotation.x = .05; box(g, .26, .05, .07, 0, .07, .2, 0xf5c543, 0x4a3300); rod(.06, .24, 0, .07, .34, 0x5b3a26); }
  else if (GUNS[type]) { const t = type === 'tommy', s = type === 'shotgun'; if (s) for (const q of [-1, 1]) rod(.05, .8, q * .026, .1, -.3, 0x33363a, 'metal'); else rod(.04, type === 'rifle' ? .95 : .6, 0, .11, -.35, 0x33363a, 'metal'); box(g, .08, .11, .36, 0, .08, .05, t ? 0x3c4148 : 0x4a4e53, 0, 'metal'); box(g, .07, .12, .36, 0, .05, .36, 0x6b4630).rotation.x = .14; box(g, .08, .06, .26, 0, .05, -.25, 0x6b4630); if (t) as(box(g, .2, .2, .2, 0, -.02, -.04, 0x3d4247), tube, .24, .09, .24); if (type === 'rifle') rod(.06, .28, 0, .2, .02, 0x33363a, 'metal'); if (type === 'carbine') box(g, .05, .2, .09, 0, -.03, -.06, 0x33363a, 0, 'metal').rotation.x = -.2; }
  else box(g, .6, .4, .38, 0, .2, 0, c);
  return g;
}
const gemG = new THREE.OctahedronGeometry(.55);
function drop(f, type, x, y, z) {
  const g = relic(new THREE.Group(), type); g.position.set(x, y, z); g.rotation.y = R(6); f.g.add(g);
  f.loot.push({ id: f.nid++, dyn: 1, type, x, y, z, m: g, amt: type === 'cash' ? 5 * Math.max(1, Math.round(Math.round(R(2, 6)) * dif().pay)) : type === 'safe' ? 5 * Math.round(Math.round(R(10, 20)) * dif().pay) : type === 'chest' ? 5 * Math.round(Math.round(R(26, 44)) * dif().pay) : type === 'ammo' ? Math.round(10 * dif().pay) : 1 });
}
function wall(f, w, h, d, x, y, z, c, e, k) { f.walls.push({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, z0: z - d / 2, z1: z + d / 2 }); return box(f.g, w, h, d, x, y, z, c, e, k); }
const roofG = (() => { const q = new THREE.ConeGeometry(9.5, 3.6, 4).toNonIndexed(); q.computeVertexNormals(); return q; })(), glassM = litMat({ color: 0x2a3840, roughness: .12, metalness: .5 });
function house(f, x, z, s, c, roof) { // s: side of the runway, the door faces it
  const w = 12, d = 10, h = 4.4, fx = x - s * w / 2, K = ['wood', 'wood', 'plaster', 'brick', 'brick', 'plaster'][f.b]; f.pads.push([x, z, 6.4, 5.4]);
  box(f.g, w, .1, d, x, .05, z, 0x7a5a42);
  wall(f, .4, h, d, x + s * w / 2, h / 2, z, c, 0, K); wall(f, w, h, .4, x, h / 2, z - d / 2, c, 0, K); wall(f, w, h, .4, x, h / 2, z + d / 2, c, 0, K);
  for (const k of [-1, 1]) { wall(f, .4, h, 3.6, fx, h / 2, z + k * 3.2, c, 0, K); box(f.g, .44, 1.3, 1.5, fx, 2.3, z + k * 3.2, 0x2b3a44).material = glassM; for (const q of [-.78, 0, .78]) box(f.g, .5, 1.5, .1, fx, 2.3, z + k * 3.2 + q, 0xe6dcc6, 0, 'wood'); for (const q of [-.7, .7]) box(f.g, .5, .1, 1.6, fx, 2.3 + q, z + k * 3.2, 0xe6dcc6, 0, 'wood'); box(f.g, .52, .16, 1.9, fx, 1.6, z + k * 3.2, 0xd8cdb6, 0, 'wood'); }
  wall(f, .4, 1.4, 2.8, fx, h - .7, z, c, 0, K);
  for (const k of [-1.45, 1.45]) box(f.g, .5, 3.1, .16, fx, 1.5, z + k, 0x5b4a3a); box(f.g, .5, .16, 3, fx, 3.02, z, 0x5b4a3a);
  for (const a of [-1, 1]) for (const b of [-1, 1]) box(f.g, .46, h, .46, x + a * w / 2, h / 2, z + b * d / 2, K === 'wood' ? 0x5b4a3a : 0xb9ab92, 0, K === 'wood' ? 'wood' : 'concrete');
  if (roof) { const r = new THREE.Mesh(roofG, mat(roof, 0, 'shingle')); r.rotation.y = Math.PI / 4; r.scale.set(1, 1, .88); box(f.g, w + .7, .14, d + .7, x, h + .03, z, 0x4a3a32); box(f.g, .9, 2.6, .9, x + s * 3, h + 2.2, z + 1.5, 0x9a5a44, 0, 'brick'); box(f.g, 1.1, .2, 1.1, x + s * 3, h + 3.5, z + 1.5, 0x6d645b); r.position.set(x, h + 1.8, z); r.castShadow = true; f.g.add(r); f.walls.push({ x0: x - w / 2, x1: x + w / 2, y0: h, y1: h + 1.5, z0: z - d / 2, z1: z + d / 2 }); }
  else { const b = box(f.g, w, .3, 3, x, h - 1.2, z + 2, 0x4a3a32); b.rotation.x = .5; box(f.g, 2, .6, 2, x + s * 3, .3, z - 2, 0x6d645b); }
  box(f.g, 2.4, .9, 1.1, x + s * 4.3, .5, z + 3, 0x8a5632); // table
  return [[x + s * 4.3, .95, z + 3], [x + s * 4, .1, z - 3.2], [x - s * 1, .1, z + 3.6], [x + s * 1, .1, z - 3.6]];
}
const TABLE = { ghost: ['radio', 'art', 'watch', 'cash', 'parts', 'ammo', 'med', 'patch', 'fuel', 'gold'], home: ['radio', 'ammo'], post: ['fuel', 'parts', 'patch', 'ammo', 'med', 'watch', 'radio', 'art', 'cash', 'ammo'], enemy: ['gold', 'art', 'watch', 'parts', 'ammo', 'med', 'patch', 'fuel', 'cash', 'gold', 'ammo'] };
function build(f) {
  rng = seeded(worldSeed + f.i * 7919); f.nid = 0; raise(f); pack(f); rng = Math.random; f.loot.forEach(o => { o.dyn = 0; }); f.fixed = f.nid;
  if (net && net.role === 'guest') { f.foes.forEach(e => scene.remove(e.m)); f.foes = []; }
}
const unloot = (f, o) => { f.g.remove(o.m); const i = f.loot.indexOf(o); if (i >= 0) f.loot.splice(i, 1); };
const archG = new THREE.CylinderGeometry(13, 13, 26, 28, 1, false, 0, Math.PI); archG.rotateZ(Math.PI / 2); archG.rotateY(Math.PI / 2); archG.rotateZ(Math.PI / 2); archG.computeBoundingBox(); { const b = archG.boundingBox; archG.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2); archG.scale(1, .42, 1); archG.computeVertexNormals(); }
const gableG = (() => { const s = new THREE.Shape(); s.moveTo(-12, 0); s.lineTo(-8, 5.6); s.lineTo(0, 8.6); s.lineTo(8, 5.6); s.lineTo(12, 0); const q = new THREE.ExtrudeGeometry(s, { depth: 24.4, bevelEnabled: false }); q.translate(0, 0, -12.2); return q; })();
function raise(f) {
  if (f.g) { scene.remove(f.g); f.packed.forEach(q => q.dispose()); (f.foes || []).forEach(e => scene.remove(e.m)); }
  const g = f.g = new THREE.Group(); f.walls = []; f.pads = []; f.loot = []; turfX = 1e9; f.foes = []; f.trader = f.folk = null; scene.add(g); if (f.i > LAST) return town(f);
  const { x, z } = f, dirt = f.kind === 'home';
  box(g, 28, .12, 460, x, .02, z, dirt ? 0xb08a5a : 0x4a4745).castShadow = false;
  for (let k = -7; k <= 7; k++) box(g, .9, .14, 14, x, .03, z + k * 30, dirt ? 0x967247 : 0xf1e7d0).castShadow = false;
  if (!dirt) for (const s of [-1, 1]) for (let k = 0; k < 4; k++) box(g, 1.6, .14, 16, x + s * (3 + k * 2.7), .03, z + 212, 0xf1e7d0).castShadow = false;
  for (let k = -9; k <= 9; k++) for (const s of [-1, 1]) { as(box(g, .3, .3, .3, x + s * 15, .1, z + k * 25, 0x3d4247), tube, .3, .2, .3); as(box(g, .3, .3, .3, x + s * 15, .28, z + k * 25, 0xffd27a, 0xd89030), ball, .24, .3, .24); }
  box(g, .2, 7, .2, x + 22, 3.5, z + 190, 0xeeeeee); const so = box(g, 3.4, .8, .8, x + 23.8, 6.6, z + 190, 0xf0683a); so.rotation.z = -.15;
  if (f.kind === 'city') return city(f);
  const spots = [], cols = [[0xcfae7c, 0xb8432c], [0x8a6a4c, 0x3f5a48], [0xc88a62, 0x7a4a2a], [0x7d756c, 0], [0x9fb0b8, 0x5b3a26], [0xe2d3b2, 0x3f6f8c]][f.i];
  // barn or hangar
  const hz = z + 120, hs = 1, hx = x + 58, hc = dirt ? 0x8f3a2a : 0x7d8a86, hk = dirt ? 'wood' : 'tin'; f.pads.push([hx, hz, 12.5, 12.5]); box(g, 24, .1, 24, hx, .03, hz, dirt ? 0xb08a5a : 0x6d645b).castShadow = false;
  wall(f, .5, 9, 24, hx + 12, 4.5, hz, hc, 0, hk); wall(f, 24, 9, .5, hx, 4.5, hz - 12, hc, 0, hk); wall(f, 24, 9, .5, hx, 4.5, hz + 12, hc, 0, hk);
  const rf = box(g, 26, .6, 26, hx, 9.3, hz, dirt ? 0x5b3a26 : 0x59635f, 0, dirt ? 'wood' : 'tin'); if (!dirt) { const a = new THREE.Mesh(archG, mat(0x6f7a76, 0, 'tin')); a.position.set(hx, 9.5, hz); a.castShadow = a.receiveShadow = true; g.add(a); } f.walls.push({ x0: hx - 13, x1: hx + 13, y0: 9, y1: 10, z0: hz - 13, z1: hz + 13 });
  if (dirt) { const a = new THREE.Mesh(gableG, mat(0x8f3a2a, 0, 'wood')); a.position.set(hx, 9.5, hz); a.castShadow = true; g.add(a); for (const [q, y, t, l] of [[-10.25, 12.2, .951, 7.5], [10.25, 12.2, -.951, 7.5], [-4.05, 16.8, .359, 8.9], [4.05, 16.8, -.359, 8.9]]) { const m = box(g, l, .3, 27.4, hx + q, y, hz, 0x5a4a40, 0, 'shingle'); m.rotation.z = t; } for (const s of [-1, 1]) box(g, .3, 9, .8, hx - 12, 4.5, hz + s * 11.8, 0xfff1d6); }
  spots.push([hx + 8, .1, hz - 8], [hx + 8, .1, hz + 8], [hx, .1, hz + 9]);
  const layout = f.kind === 'home' ? [[1, 70]] : [[-1, 90], [-1, 40], [-1, -30], [1, 50], [1, -20], [1, -80]].slice(0, f.kind === 'enemy' ? 6 : 5);
  layout.forEach(([s, dz], k) => spots.push(...house(f, x + s * (44 + (k % 2) * 12), z + dz, s, cols[0], cols[1] && !(f.kind === 'enemy' && k === 2) ? cols[1] : 0)));
  // yard clutter: crates, barrels, sandbags
  const n = dirt ? 5 : 12;
  for (let k = 0; k < n; k++) {
    const s = k % 2 ? 1 : -1, cx = x + s * R(22, 36), cz = z + R(-110, 100), t = k % 3;
    if (t === 0) { wall(f, 1.6, 1.6, 1.6, cx, .8, cz, 0x9a6b3f); box(g, 1.7, .2, 1.7, cx, 1.5, cz, 0x6b4a33); if (!dirt) spots.push([cx, 1.6, cz]); }
    if (t === 1) for (const o of [0, 1.3]) { as(wall(f, 1, 1.5, 1, cx, .75, cz + o, o ? 0x3f6f8c : 0xa8482f), drumG, 1, 1.5, 1); }
    if (t === 2) { wall(f, .9, .9, 5, cx, .45, cz, 0xb5a27a); box(g, .8, .5, 4, cx, 1.1, cz, 0xa6936b); }
  }
  if (dirt) {
    for (let k = 0; k < 9; k++) box(g, 1.7, 1.5, 1.7, x - 30 - (k % 3) * 2, .75 + (k > 5 ? 1.5 : 0), z + 150 + Math.floor(k / 3) % 2 * 2, 0xd9b04a);
    for (let k = 0; k < 6; k++) { const cx = x + 26 + R(12), cz = z + 95 + R(-8, 8); const hen = new THREE.Mesh(henG, vmat('cloth')); hen.position.set(cx, 0, cz); hen.rotation.y = k * 1.9; hen.castShadow = true; g.add(hen); }
    for (let k = 0; k < 24; k++) box(g, .2, 1.3, .2, x - 24, .65, z + 190 - k * 5, 0xfff1d6); box(g, .12, .16, 118, x - 24, 1, z + 132, 0xfff1d6);
    drop(f, 'fuel', x + 9, .1, z + 160); drop(f, 'fuel', hx - 4, .1, hz + 3); drop(f, 'patch', hx + 5, .1, hz); drop(f, 'radio', x + 51, .95, z + 73); drop(f, 'ammo', hx + 7, .1, hz + 6);
    return;
  }
  if (f.kind === 'enemy') { // tower, tank, flag
    for (const a of [-1, 1]) for (const b of [-1, 1]) wall(f, .5, 10, .5, x - 30 + a * 2, 5, z - 60 + b * 2, 0x5b4a3a);
    box(g, 6, .4, 6, x - 30, 10, z - 60, 0x5b4a3a); box(g, 6, 1.2, .3, x - 30, 10.8, z - 57, 0x5b4a3a); box(g, 6.6, .3, 6.6, x - 30, 13, z - 60, 0x59635f, 0, 'tin'); for (const a of [-1, 1]) for (const b of [-1, 1]) { box(g, .22, 3, .22, x - 30 + a * 2.8, 11.5, z - 60 + b * 2.8, 0x5b4a3a); const q = box(g, .16, 6.4, .16, x - 30 + a * 2, 5, z - 60, 0x5b4a3a); q.rotation.x = b * .68; }
    box(g, .25, 14, .25, x + 26, 7, z, 0xdddddd); box(g, 4.5, 2.6, .1, x + 28.4, 12.4, z, 0x8c2f22); box(g, 1.4, 1.4, .14, x + 28.4, 12.4, z, 0x1d1512);
  }
  if (f.kind !== 'home') { const tx = x + (f.kind === 'enemy' ? 30 : -32), tz = z - 120, tc = f.i === 3 ? 0x2f2a27 : 0x5a5f48; wall(f, 4, 1.6, 7, tx, 1.1, tz, tc); wall(f, 2.8, 1.2, 3, tx, 2.5, tz, tc); const b = as(box(g, .4, .4, 5, tx, 2.75, tz + 3.6, 0x3a3532, 0, 'metal'), tube, .34, 5, .34); b.rotation.x = Math.PI / 2 + .1; as(box(g, 1, 1, 1, tx, 3.15, tz, tc), tube, 1.3, .3, 1.3); for (const s of [-1, 1]) for (let q = -3; q <= 3; q++) as(box(g, 1, 1, 1, tx + s * 1.95, .55, tz + q * 1.02, 0x3d4247), tube, .95, .96, .95).rotation.z = Math.PI / 2; for (const s of [-1, 1]) box(g, .9, 1.15, 7.4, tx + s * 1.9, .6, tz, 0x2b2522); }
  if (f.kind === 'post') {
    stall(f, x - 26, z + 130);
  }
  // loot: always enough fuel and an engine fix, then luck
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(R(i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  const list = ['fuel', 'fuel', 'parts', 'patch', 'watch', f.kind === 'enemy' ? 'gold' : 'radio', 'ammo', 'med'];
  while (list.length < (f.kind === 'enemy' ? 20 : 15)) list.push(pick(TABLE[f.kind]));
  list.forEach((t, k) => spots[k] && drop(f, t, ...spots[k]));
  const foes = f.kind === 'enemy' ? 5 + f.i : 1 + f.i;
  for (let k = 0; k < foes; k++) foe(f, x + (k % 2 ? 1 : -1) * R(24, 66), z + R(-130, f.kind === 'enemy' ? 60 : 10), f.kind === 'enemy' && k === 0);
  dungeon(f);
}
const DENS = { 1: ['The Pinewood mine', 0x6b4a33, 'wood'], 2: ['The raider bunker', 0x77706a, 'concrete'], 3: ['The Ashfield crypt', 0x8a8278, 'brick'], 4: ['The frozen vault', 0x93a7b0, 'concrete'], 5: ["The smugglers' tunnels", 0x9a5a44, 'brick'] };
const DX = 2000, DC = 13, DH = 4.4, deep = x => x > 1500, glowM = puffM({ color: 0xff9a40, blending: THREE.AdditiveBlending, opacity: .55 });
function dungeon(f) {
  const g = f.g, [n, c, k] = DENS[f.i], W = 3, D = f.i < 3 ? 3 : 4, ox = f.x - 84, oz = f.z + 6, cx = q => DX + (q - 1) * DC, cz = r => f.z + ((D - 1) / 2 - r) * DC;
  f.den = { n, x: ox + 3.6, z: oz, ix: DX, iz: cz(0) + 2.5, ox: DX, oz: cz(0) + 5.6 };
  f.pads.push([ox, oz, 3, 4], [DX, f.z, W * DC / 2 + 2, D * DC / 2 + 2]);
  // the way in, up above
  wall(f, 6, 3.4, 7, ox, 1.7, oz, c, 0, k); box(g, 6.8, .5, 8, ox, 3.6, oz, 0x5f5a54, 0, 'concrete'); box(g, 4.6, .6, 5.4, ox - .6, 4.1, oz, 0x5f5a54, 0, 'concrete');
  box(g, .1, 2.7, 2.4, ox + 3.01, 1.35, oz, 0x060505); for (const s of [-1, 1]) { box(g, .5, 2.9, .4, ox + 3.1, 1.45, oz + s * 1.4, 0x4a3a32); wall(f, 2.6, 1.3, .5, ox + 4.2, .65, oz + s * 1.9, 0x6d645b); as(box(g, .3, .3, .3, ox + 5.2, 1.5, oz + s * 1.9, 0xffc060, 0xe08a20), ball, .34, .42, .34); } box(g, .5, .4, 3.2, ox + 3.1, 3, oz, 0x4a3a32); box(g, 2.6, .1, 3, ox + 4.3, .05, oz, 0x4a4745);
  // a maze of rooms: every room can be reached, the boss waits in the one farthest in
  const open = new Set(), ek = (a, b) => [a, b].map(String).sort().join('|'), seen = new Set(['1,0']), st = [[1, 0]], nb = ([q, r]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [q + a, r + b]).filter(([a, b]) => a >= 0 && a < W && b >= 0 && b < D);
  while (st.length) { const t = st[st.length - 1], o = nb(t).filter(p => !seen.has(String(p))); if (!o.length) { st.pop(); continue; } const p = pick(o); seen.add(String(p)); open.add(ek(t, p)); st.push(p); }
  const far = { '1,0': 0 }, qu = [[1, 0]]; while (qu.length) { const t = qu.shift(); for (const p of nb(t)) if (open.has(ek(t, p)) && far[p] === undefined) { far[p] = far[t] + 1; qu.push(p); } }
  const rooms = Object.keys(far).sort((a, b) => far[a] - far[b]).map(s => s.split(',').map(Number)), boss = rooms[rooms.length - 1];
  const spare = []; for (const t of rooms) for (const p of nb(t)) if (String(t) < String(p) && !open.has(ek(t, p)) && t !== boss && String(p) !== String(boss)) spare.push(ek(t, p)); if (spare.length) open.add(pick(spare)); // one shortcut
  box(g, W * DC + 1, .12, D * DC + 1, DX, 0, f.z, 0x6d645b); box(g, W * DC + 1, .4, D * DC + 1, DX, DH + .2, f.z, 0x4a4038, 0, k === 'wood' ? 'wood' : 'concrete');
  const part = (x, z, len, way) => way ? wall(f, .7, DH, len, x, DH / 2, z, c, 0, k) : wall(f, len, DH, .7, x, DH / 2, z, c, 0, k), torch = {};
  const side = (x, z, way, a, b) => { // way 1: the wall runs along z
    if (a && b && open.has(ek(a, b))) { for (const s of [-1, 1]) { part(way ? x : x + s * 4.15, way ? z + s * 4.15 : z, 4.7, way); box(g, way ? .9 : .3, 3.1, way ? .3 : .9, way ? x : x + s * 1.75, 1.55, way ? z + s * 1.75 : z, 0x4a3a32); } box(g, way ? .7 : 3.6, 1.4, way ? 3.6 : .7, x, DH - .7, z, c, 0, k); box(g, way ? .9 : 3.8, .3, way ? 3.8 : .9, x, 3.1, z, 0x4a3a32); return; }
    part(x, z, DC, way); for (const [t, s] of [[a, -1], [b, 1]]) if (t) (torch[t] = torch[t] || []).push(way ? [x + s * .5, z + 2.6] : [x + 2.6, z + s * .5]);
  };
  const ok = (q, r) => q >= 0 && q < W && r >= 0 && r < D ? [q, r] : null;
  for (let r = 0; r < D; r++) for (let q = 0; q <= W; q++) side(cx(0) - DC / 2 + q * DC, cz(r), 1, ok(q - 1, r), ok(q, r));
  for (let q = 0; q < W; q++) for (let r = 0; r <= D; r++) side(cx(q), cz(0) + DC / 2 - r * DC, 0, ok(q, r), ok(q, r - 1));
  for (let q = 0; q <= W; q++) for (let r = 0; r <= D; r++) box(g, 1.1, DH, 1.1, cx(0) - DC / 2 + q * DC, DH / 2, cz(0) + DC / 2 - r * DC, 0x5f5a54, 0, k === 'wood' ? 'wood' : 'concrete');
  for (const t of rooms) for (const [x, z] of (torch[t] || []).slice(0, 2)) { box(g, .14, .6, .14, x, 2.1, z, 0x3a2a20); as(box(g, .3, .3, .3, x, 2.55, z, 0xffb050, 0xff8a20), ball, .24, .4, .24); const s = new THREE.Sprite(glowM); s.position.set(x, 2.6, z); s.scale.set(2.6, 2.6, 1); g.add(s); }
  // daylight on the stairs out
  { const z = f.den.oz + .48; box(g, 2.4, 2.8, .1, DX, 1.6, z, 0xdfeaf0, 0x9fb4c0); for (const s of [-1, 1]) box(g, .3, 3.1, .3, DX + s * 1.3, 1.55, z, 0x4a3a32); box(g, 2.9, .3, .3, DX, 3.1, z, 0x4a3a32); for (let i = 0; i < 3; i++) box(g, 2.3, .18 * (i + 1), .4, DX, .09 * (i + 1), z - 1 + i * .36, 0x6d645b); }
  const spots = []; for (const t of rooms) { if (!far[t]) continue; const x = cx(t[0]), z = cz(t[1]), co = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; co.splice(Math.floor(R(4)), 1);
    co.forEach(([a, b], i) => { const px = x + a * R(4.3, 5), pz = z + b * R(4.3, 5); if (i === 2 && R() < .5) return; if (R() < .35) as(wall(f, 1, 1.5, 1, px, .75, pz, pick([0x3f6f8c, 0xa8482f])), drumG, 1, 1.5, 1); else { wall(f, 1.5, 1.2, 1.5, px, .6, pz, 0x9a6b3f); if (t !== boss && i < 2) spots.push([px, 1.2, pz]); } });
    if (t !== boss) spots.push([x + R(-3, 3), .07, z + R(-3, 3)]);
    for (let i = 0; i < 4; i++) { const b = as(box(g, .1, .1, .1, x + R(-5, 5), .1, z + R(-5, 5), 0xd9d2c0), tube, .07, R(.3, .6), .07); b.rotation.set(Math.PI / 2, 0, R(3)); } }
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(R(i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  const list = ['medal', 'ruby', 'ammo', 'ammo', 'nade', 'medkit', f.i % 2 ? 'rocket' : 'goldkit', 'cash', 'medal', 'fuel', 'gold']; if (D > 3) list.push('ruby', 'ammo', 'goldkit', 'cash'); list.forEach((t, i) => spots[i] && drop(f, t, ...spots[i]));
  const bx = cx(boss[0]), bz = cz(boss[1]); drop(f, 'chest', bx, .07, bz - 1); drop(f, RELICS[(f.i + Math.floor(worldSeed % 3 + 3)) % 3], bx - 2.4, .07, bz + .5); drop(f, f.i % 2 && f.i > 1 ? 'crown' : 'ruby', bx + 2.4, .07, bz + .5);
  rooms.slice(1, -1).filter((_, i) => i).sort(() => 0).slice(0, 3 + Math.floor(f.i / 2)).forEach(t => foe(f, cx(t[0]) + R(-2, 2), cz(t[1]) + R(-2, 2), false));
  foe(f, bx, bz + 2, true); const e = f.foes[f.foes.length - 1]; e.boss = 1; e.hp *= 1.7;
}
function useDoor(f, inn) { // the screen goes dark for a moment on the stairs
  const d = f.den, s = $('fade').style; s.transition = 'none'; s.opacity = 1; setTimeout(() => { s.transition = 'opacity .7s'; s.opacity = 0; }, 120); beep(140, 60, .35, .25, 'triangle'); hiss(300, .5, .4, 90);
  Object.assign(ME, inn ? { x: d.ix, z: d.iz, y: .06, yaw: 0 } : { x: d.x + 1.4, z: d.z, y: ground(d.x + 1.4, d.z), yaw: -Math.PI / 2 }); ME.pitch = 0; ME.vy = 0; near = null;
  if (inn) { alertMsg(d.n, false, 3); once('inden', 'Keep your voice down. The good stuff is always in the last room, and so is the biggest one of them.'); did('den'); S.dens[f.i] = 1; if (Object.keys(S.dens).length === 5) did('den5'); }
}
function foe(f, x, z, big) {
  const m = person(big ? 0x3a3532 : 0x5b5a60, 0x33343a, big ? 0xd8392b : 0x8c2f22, { gun: 1, skin: 0xc99a76 }); m.scale.setScalar(big ? 1.35 : 1);
  scene.add(m); f.foes.push({ id: fid++, x, z, m, big, hp: (big ? 220 : 70) * dif().foe, yaw: R(6), cd: R(1, 2), t: 0, st: 'walk', dead: 0, tx: x, tz: z, side: R() > .5 ? 1 : -1 });
}
const litM = litMat({ color: 0x2c363c, emissive: 0xffc46a, emissiveIntensity: 0, roughness: .15, metalness: .4 });
function city(f) {
  const { g, x, z } = f, C = [0xe9d8b8, 0x7fa3b0, 0xd98a5c, 0xb9c4c2, 0x5d7f8c, 0xf0e6d2];
  const n = 90, win = new THREE.InstancedMesh(cube, litM, n * 24); let w = 0;
  for (let k = 0; k < n; k++) {
    const s = k % 2 ? 1 : -1, row = Math.floor(k / 2) % 9, c = Math.floor(k / 18), bx = x + s * (75 + c * 56 + R(-5, 5)), bz = z + 170 - row * 62 + R(-6, 6), h = R(20, 45) + c * 13 + (row > 4 ? 18 : 0), bw = R(20, 32);
    wall(f, bw, h, bw, bx, h / 2, bz, pick(C), 0, 'facade'); box(g, bw * .5, 5, bw * .5, bx, h + 2.5, bz, 0x6d7a7c);
    for (let q = 0; q < 24; q++) { const yy = 4 + (q % 6) * (h - 6) / 6, o = (Math.floor(q / 12) - .5) * bw * .5; q % 12 < 6 ? M4.compose(V(bx - s * bw / 2, yy, bz + o), Q4.identity(), V(.3, 1.8, 1.7)) : M4.compose(V(bx + o, yy, bz + bw / 2), Q4.identity(), V(1.7, 1.8, .3)); win.setMatrixAt(w++, M4); }
  }
  win.frustumCulled = false; g.add(win);
  for (let k = 0; k < 26; k++) { const p = person(pick([0x9a4438, 0x4a6478, 0xb89a50, 0x5f7a4c, 0xd8d4ca]), 0x3a3532, 0); p.position.set(x + (k % 2 ? 1 : -1) * R(18, 27), 0, z + R(-150, 100)); p.rotation.y = k % 2 ? Math.PI / 2 : -Math.PI / 2; p.arms.forEach((a, q) => { a.rotation.set(0, 0, (q ? 1 : -1) * 2.75); }); g.add(p); }
  box(g, 40, 6, .5, x, 20, z - 228, 0xf5c543); for (const s of [-1, 1]) wall(f, 1.5, 23, 1.5, x + s * 20, 11.5, z - 228, 0xfff1d6);
}
/* ---------- small towns: some empty, some with people and a store ---------- */
const FOLK = ['The raiders at the red-flag bases sleep next to the gold.', 'Fly low past the flak guns. They cannot aim down.', 'Empty towns still have a safe or two. Look inside the houses.', 'I pay in kindness, but the store pays more for paintings than the trading posts do.', 'Haven City still has its lights on. Everybody says so.', 'That plane is older than my mother. Good luck up there.', 'Raiders come out after dark, but they leave us alone here.', 'Full throttle cooks an engine that old. Ease off once you are up.'];
function stall(f, tx, tz) {
  const g = f.g; f.trader = { x: tx, z: tz };
  wall(f, 1.2, 1.2, 7, tx + 2, .6, tz, 0x8a5632); box(g, 1.6, .15, 7.4, tx + 2, 1.25, tz, 0xc58f52); wall(f, .3, 4, 8, tx - 3, 2, tz, 0x6b4a33);
  const c = f.kind === 'town' ? 0x3f6f8c : 0xd8392b; for (let k = 0; k < 4; k++) box(g, 7, .2, 2, tx, 4.2, tz - 3 + k * 2, k % 2 ? 0xfff1d6 : c, 0, 'cloth'); for (const s of [-1, 1]) box(g, .2, 4.1, .2, tx + 3.2, 2, tz + s * 3.8, 0x5b3a26);
  const t = person(0x4f7f6a, 0x5b3a26, 0xd9b04a); t.position.set(tx, 0, tz); t.rotation.y = -Math.PI / 2; g.add(t);
  box(g, .3, 1.6, 6, tx + 3.4, 5.1, tz, 0xf5c543); box(g, .32, 1, .5, tx + 3.45, 5.1, tz, 0x1d1512); box(g, .32, .25, 1.4, tx + 3.45, 5.5, tz, 0x1d1512);
}
function car(f, x, z, c, wreck) {
  const g = f.g, k = wreck ? 'metal' : 'plain', y = wreck ? -.18 : 0; wall(f, 1.9, .7, 4.3, x, .75 + y, z, c, 0, k); f.walls[f.walls.length - 1].y1 = 1.7;
  box(g, 1.6, .75, 2, x, 1.42 + y, z + .3, c, 0, k); for (const s of [-1, 1]) { box(g, .06, .5, 1.6, x + s * .8, 1.45 + y, z + .3, 0x2a3840); for (const q of [-1.35, 1.35]) if (!wreck || s * q < 1) as(box(g, .4, .4, .4, x + s * .85, .4, z + q, 0x241f1d), tube, .8, .3, .8).rotation.z = Math.PI / 2; as(box(g, .3, .3, .3, x + s * .62, .85 + y, z - 2.15, 0xfff1d6), ball, .32, .32, .15); }
  box(g, 1.4, .5, .06, x, 1.45 + y, z - .7, 0x2a3840).rotation.x = -.3; box(g, 1.8, .16, .2, x, .5 + y, z - 2.2, 0x8f9aa3); if (wreck) { const h = box(g, 1.6, .06, 1.2, x, 1.5, z - 1.35, c, 0, k); h.rotation.x = .7; }
}
function chapel(f, x, z, ghost) {
  const g = f.g, c = ghost ? 0x94897a : 0xe8dcc4, k = f.b === 3 || f.b === 2 ? 'plaster' : 'wood', r = ghost ? 0x4a4038 : 0x7a4a3a; f.pads.push([x, z, 9, 6]);
  wall(f, 16, 7, 10, x, 3.5, z, c, 0, k); for (const s of [-1, 1]) { const m = box(g, 17, .3, 6.6, x, 9, z + s * 2.6, r, 0, 'shingle'); m.rotation.x = s * .72; }
  const e = new THREE.Mesh(prismG, mat(c, 0, k)); e.position.set(x, 7, z); e.scale.set(15.9, 4.4, 10); e.castShadow = true; g.add(e);
  const fx = x + (x > f.x ? -1 : 1) * 9; wall(f, 4, 13, 4, fx, 6.5, z, c, 0, k); const p = new THREE.Mesh(spireG, mat(r, 0, 'shingle')); p.position.set(fx, 16, z); if (ghost) p.rotation.z = .12; p.castShadow = true; g.add(p);
  const d = fx + (x > f.x ? -1 : 1) * 2.02; box(g, .12, 3, 1.8, d, 1.5, z, 0x5b3a26); for (const y of [6, 10]) box(g, .12, 1.6, .9, d, y, z, 0x2a3840);
}
const prismG = (() => { const s = new THREE.Shape(); s.moveTo(-.5, 0); s.lineTo(0, 1); s.lineTo(.5, 0); const q = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); q.translate(0, 0, -.5); q.rotateY(Math.PI / 2); return q; })();
const spireG = (() => { const q = new THREE.ConeGeometry(3.3, 6, 4).toNonIndexed(); q.rotateY(Math.PI / 4); q.computeVertexNormals(); return q; })();
function town(f) {
  const { g, x, z } = f, ghost = f.kind === 'ghost', L = f.hl, spots = [], homes = [];
  box(g, 22, .12, L * 2, x, .02, z, ghost ? 0xb08a5a : 0x4a4745).castShadow = false;
  if (ghost) for (const s of [-1, 1]) box(g, 1, .14, L * 2 - 24, x + s * 1.9, .03, z, 0x967247).castShadow = false;
  else { for (let k = -6; k <= 6; k++) box(g, .6, .14, 9, x, .03, z + k * 27, 0xf1e7d0).castShadow = false; for (const s of [-1, 1]) box(g, 3, .3, 250, x + s * 14, .05, z, 0x6d645b).castShadow = false; }
  for (let k = -6; k <= 6; k++) for (const s of [-1, 1]) if (!ghost || k % 3 === 0) { as(box(g, .3, .3, .3, x + s * 11.8, .3, z + k * 29, 0x3d4247), tube, .3, .3, .3); as(box(g, .3, .3, .3, x + s * 11.8, .52, z + k * 29, 0xffd27a, 0xd89030), ball, .24, .3, .24); }
  // houses along the street
  const walls = ghost ? [0x8a7d6c, 0x7d756c, 0x94826a, 0x86786a] : [0xcfae7c, 0x9fb0b8, 0xe2d3b2, 0xc88a62, 0x8fa88a], roofs = ghost ? [0x5a4636, 0x4a4038, 0x4f4a40] : [0x9a4a34, 0x3f5a48, 0x4a6a7c, 0x7a4a3a];
  [[-1, 122], [1, 96], [-1, 40], [1, 34], [-1, -18], [1, -30], [1, -92], [-1, -84]].forEach(([s, dz], k) => {
    const hx = x + s * (31 + k % 3 * 2.5), gone = ghost && k % 3 === 2; homes.push(...house(f, hx, z + dz, s, walls[k % walls.length], gone ? 0 : roofs[k % roofs.length]));
    const fx = hx - s * 6.3; if (ghost) for (const q of [-1, 1]) if (R() < .7) for (const y of [1.9, 2.5]) box(g, .08, .24, 2.2, fx, y + R(-.1, .1), z + dz + q * 3.2, 0x6b4a33).rotation.x = R(-.25, .25);
    if (!ghost) for (const q of [-1, 1]) { box(g, .5, .35, 1.7, fx - s * .15, 1.35, z + dz + q * 3.2, 0x8a5632); for (let i = 0; i < 4; i++) as(box(g, .2, .2, .2, fx - s * .2, 1.62, z + dz + q * 3.2 - .6 + i * .4, [0xc8504a, 0xe2b84a, 0xd8d4ca][i % 3]), ball, .32, .3, .32); }
  });
  chapel(f, x - 66, z + 8, ghost);
  // water tower, well, cars
  const wx = x + 54, wz = z + 64; for (const a of [-1, 1]) for (const b of [-1, 1]) wall(f, .4, 11, .4, wx + a * 2.3, 5.5, wz + b * 2.3, 0x5b4a3a); box(g, 6, .3, 6, wx, 11, wz, 0x5b4a3a); const tk = as(box(g, 1, 1, 1, wx, 13.6, wz, 0x8a5632, 0, ghost ? 'tin' : 'wood'), tube, 5.4, 5, 5.4), cap1 = new THREE.Mesh(spireG, mat(0x59635f, 0, 'tin')); cap1.position.set(wx, 17.4, wz); cap1.scale.set(1.1, .45, 1.1); g.add(cap1); if (ghost) { tk.rotation.z = .1; cap1.rotation.z = .1; cap1.position.x -= .5; }
  as(wall(f, 1.9, 1, 1.9, x + 19, .5, z + 66, 0x8a8278, 0, 'concrete'), tube, 1.9, 1, 1.9); for (const s of [-1, 1]) box(g, .14, 2.4, .14, x + 19, 1.2, z + 66 + s * .85, 0x5b4a3a); box(g, 1.5, .12, 2.4, x + 19, 2.45, z + 66, 0x5b3a26, 0, 'shingle');
  car(f, x + 18, z + 4, ghost ? 0x7a4a34 : 0x4a6a7c, ghost); car(f, x - 18.5, z - 52, ghost ? 0x6a6258 : 0xb0583a, ghost); if (ghost) car(f, x + 20, z - 122, 0x5e6a5a, 1);
  for (let k = 0; k < 6; k++) { const s = k % 2 ? 1 : -1, cx = x + s * R(17.5, 21), cz = z + [-112, 122, 62, -62, -2, -8][k]; if (k % 3 === 2) as(wall(f, 1, 1.5, 1, cx, .75, cz, 0x3f6f8c), drumG, 1, 1.5, 1); else { wall(f, 1.5, 1.5, 1.5, cx, .75, cz, 0x9a6b3f); spots.push([cx, 1.5, cz]); } }
  if (ghost) for (let k = 0; k < 7; k++) { const cx = x + (k % 2 ? 1 : -1) * R(18, 27), cz = z + R(-150, 150); for (let i = 0; i < 4; i++) { const b = box(g, .24, .08, R(1.4, 3), cx + R(-.8, .8), .1 + i * .07, cz + R(-.8, .8), 0x6b4a33); b.rotation.y = R(3); b.rotation.x = R(-.12, .12); } }
  for (const l of [homes, spots]) for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(R(i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  if (ghost) {
    const list = ['safe', 'fuel', 'fuel', 'parts', 'patch', 'watch', 'ammo', 'med', 'cash']; while (list.length < 14) list.push(pick(TABLE.ghost)); list.forEach((t, k) => drop(f, t, ...homes[k]));
    drop(f, 'fuel', ...spots[0]); for (let k = 0; k < 1 + (f.b > 1) + (f.b > 3); k++) foe(f, x + (k % 2 ? 1 : -1) * R(20, 24), z + R(-120, 70), false);
  } else {
    stall(f, x - 21, z + 82); ['ammo', 'med', 'fuel'].forEach((t, k) => drop(f, t, ...(k < 2 ? homes[k] : spots[0]))); f.folk = [];
    for (let k = 0; k < 6; k++) { const s = k % 2 ? 1 : -1, px = x + s * 14.3, pz = z + [74, 58, 20, -12, -66, 108][k] + R(-3, 3), p = person(pick([0x9a4438, 0x4a6478, 0xb89a50, 0x5f7a4c, 0xd8d4ca]), pick([0x3a3532, 0x4a5568, 0x5b4636]), k % 3 ? pick([0x5b3a26, 0x3d4247, 0x8a7a50]) : 0, { old: k % 4 === 1 }); p.position.set(px, .2, pz); p.rotation.y = s > 0 ? Math.PI / 2 + R(-.6, .6) : -Math.PI / 2 + R(-.6, .6); g.add(p); f.folk.push({ x: px, z: pz, t: FOLK[(f.b * 3 + k) % FOLK.length] }); }
  }
}
/* thousands of planks and bricks become a few big meshes, so phones can keep up */
function pack(f) {
  const by = new Map(); for (const m of [...f.g.children]) if (m.isMesh && !m.isInstancedMesh && !m.material.vertexColors && !m.material.transparent) { const k = m.material.uuid + m.castShadow + (m.position.x > 1500); by.has(k) || by.set(k, []); by.get(k).push(m); }
  const p = V(0, 0, 0), n = V(0, 0, 0), N = new THREE.Matrix3(); f.packed = [];
  for (const l of by.values()) {
    const gs = l.map(m => m.geometry.index ? flat(m.geometry) : m.geometry), c = gs.reduce((a, g) => a + g.attributes.position.count, 0), P1 = new Float32Array(c * 3), N1 = new Float32Array(c * 3), LP = new Float32Array(c * 3), LN = new Float32Array(c * 3); let o = 0;
    l.forEach((m, i) => { m.updateMatrix(); N.getNormalMatrix(m.matrix); const a = gs[i].attributes.position.array, b = gs[i].attributes.normal.array, s = m.scale; for (let k = 0; k < a.length; k += 3, o += 3) { p.set(a[k], a[k + 1], a[k + 2]).applyMatrix4(m.matrix); n.set(b[k], b[k + 1], b[k + 2]).applyMatrix3(N).normalize(); P1[o] = p.x - f.x; P1[o + 1] = p.y; P1[o + 2] = p.z - f.z; N1[o] = n.x; N1[o + 1] = n.y; N1[o + 2] = n.z; LP[o] = a[k] * s.x; LP[o + 1] = a[k + 1] * s.y; LP[o + 2] = a[k + 2] * s.z; LN[o] = b[k]; LN[o + 1] = b[k + 1]; LN[o + 2] = b[k + 2]; } f.g.remove(m); });
    const g = new THREE.BufferGeometry(); for (const [k, v] of [['position', P1], ['normal', N1], ['lp', LP], ['ln', LN]]) g.setAttribute(k, new THREE.BufferAttribute(v, 3));
    const m0 = l[0].material, big = new THREE.Mesh(g, m0.userData.kind ? m0.userData.big || (m0.userData.big = dressUp(litMat({ color: m0.color, emissive: m0.emissive, roughness: m0.roughness, metalness: m0.metalness }), m0.userData.kind, 1)) : m0); big.position.set(f.x, 0, f.z); big.castShadow = l[0].castShadow; big.receiveShadow = true; f.g.add(big); f.packed.push(g);
  }
}
const flats = new Map(), flat = g => { let q = flats.get(g); if (!q) flats.set(g, q = g.toNonIndexed()); return q; };
SITES.forEach(build);
// flak guns and burning wrecks along the way
const flakZones = [], fireM = [puffM({ color: 0xff8a3a, blending: THREE.AdditiveBlending }), puffM({ color: 0xffc060, blending: THREE.AdditiveBlending })];
let wrecks = [];
function growWrecks() {
wrecks.forEach(g => scene.remove(g)); wrecks = []; flakZones.length = 0; rng = seeded(SEEDS[map] + 5);
for (let i = 0; i < LAST; i++) {
  const zz = -(i + .52) * LEG, g = new THREE.Group(); scene.add(g); wrecks.push(g); if (i) flakZones.push({ z: zz, r: 330 + i * 25, g });
  if (i) for (let k = 0; k < 4; k++) { const x = R(-260, 260), z = zz + R(-150, 150), y = Math.max(ground(x, z), WATER); as(box(g, 5, 1.5, 5, x, y + .5, z, 0x5a5f48), tube, 5, 1.1, 5); box(g, 1.8, 1.6, 2, x, y + 1.7, z, 0x5a5f48); const b = as(box(g, .7, .7, 7, x, y + 4, z + 1.9, 0x2a2a2a), tube, .42, 7, .42); b.rotation.x = .77; for (let q = 0; q < 9; q++) { const a = q * .7; const m = box(g, 2.2, 1.2, .9, x + Math.cos(a) * 3.4, y + .5, z + Math.sin(a) * 3.4, 0xb5a27a); m.rotation.y = Math.PI / 2 - a; } }
  for (let k = 0; k < 3; k++) { let x = R(-420, 420); const z = -(i + R(.25, .8)) * LEG; if (inTown(x, z, 130, 260)) x += x > 0 ? 260 : -260; const y = Math.max(ground(x, z), WATER); for (let q = 0; q < 12; q++) { const m = new THREE.Sprite(smokeMat(q)); if (low && q % 2) m.visible = false; const s = 14 + q * 5; m.scale.set(s, s, 1); m.position.set(x + q * q * .5, y + 4 + q * 10, z + Math.sin(q) * 4); g.add(m); } as(box(g, 6, 4, 7, x, y + .8, z, 0x2b2522), ball, 5, 3, 9); const wr = box(g, 9, .25, 2, x + 2, y + 1.6, z + 1, 0x3d4247); wr.rotation.set(.2, .5, .35); for (let q = 0; q < 4; q++) { const m = new THREE.Sprite(fireM[q % 2]); m.scale.set(7 - q, 8 - q, 1); m.position.set(x + (q % 2 - .5) * 2, y + 2 + q * 1.8, z); g.add(m); } }
}
rng = Math.random;
}
growWrecks();
function useMap(n) { // the airfields are built after this, by whoever starts the run
  worldSeed = SEEDS[n]; if (n === map) return; map = n; layTowns(); shape(); growLand(); growWrecks();
}
function smokeMat(q) { const k = 'smoke' + q % 6; return mats[k] || (mats[k] = puffM({ color: 0x4a423e, opacity: .62 })); }
// green landing smoke at the next field, wall of fire at the front
const beacon = new THREE.Group(); scene.add(beacon);
for (let q = 0; q < 14; q++) { const b = new THREE.Sprite(puffM({ color: 0x93cf74, opacity: .62 - q * .025 })); b.scale.set(8 + q * 2.4, 11 + q * 2, 1); b.position.set(q * q * .25, 5 + q * 8, 0); beacon.add(b); }
const front = new THREE.Group(); scene.add(front);
{ const a = [0, 1, 2].map(() => puffM({ color: 0x3b2f2d, opacity: .9, fog: false })), b = [0, 1].map(() => puffM({ color: 0xff7a30, fog: false, blending: THREE.AdditiveBlending }));
  for (let k = 0; k < 110; k++) { const f = k % 3 === 0, m = new THREE.Sprite(f ? b[k % 2] : a[k % 3]), s = f ? R(60, 120) : R(170, 330); m.scale.set(s * 1.2, s, 1); m.position.set(R(-1000, 1000), f ? R(4, 22) : R(30, 190), R(0, 130) + (f ? 0 : 40)); front.add(m); } }

/* ---------- particles ---------- */
const parts = []; let pi = 0;
for (let i = 0; i < 170; i++) { const m = new THREE.Sprite(puffM()); m.visible = false; scene.add(m); parts.push({ m, v: V(0, 0, 0), t: 1, l: 1 }); }
function puff(x, y, z, vx, vy, vz, s, grow, life, c, o = .8) {
  const p = parts[pi = (pi + 1) % parts.length]; p.m.visible = true; p.m.position.set(x, y, z); p.v.set(vx, vy, vz); p.s = s *= 1.9; p.g = grow * 1.7; p.t = 0; p.l = life; p.o = o; p.m.material.color.setHex(c); p.m.scale.setScalar(s);
}
function boom(x, y, z, k = 1) { for (let i = 0; i < 16 * Math.min(k, 1.4); i++) puff(x, y, z, R(-9, 9) * k, R(-2, 11) * k, R(-9, 9) * k, R(1, 2.4) * k, 3 * k, R(.5, 1.3), pick([0xff7a30, 0xffc04d, 0x3a3230, 0x3a3230]), .9); }
const tracers = [];
for (let i = 0; i < 24; i++) { const m = new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ color: 0xffd97a })); m.visible = false; scene.add(m); tracers.push({ m, t: 0 }); } let ti = 0;
function tracer(a, b, c = 0xffd97a, w = .05) { const t = tracers[ti = (ti + 1) % 24], d = a.distanceTo(b); t.m.visible = true; t.t = .07; t.m.material.color.setHex(c); t.m.position.copy(a).lerp(b, .5); t.m.scale.set(w, w, d); t.m.lookAt(b); }

/* ---------- hands ---------- */
const hands = new THREE.Group(); cam.add(hands); hands.position.set(.32, -.3, -.6);
function drawGun() {
  hands.clear(); const id = holding(), b = (...a) => { const m = box(hands, ...a); m.castShadow = false; return m; };
  const t = (r, l, x, y, z, c, k) => { const m = as(box(hands, .1, .1, .1, x, y, z, c, 0, k), tube, r, l, r); m.rotation.x = Math.PI / 2; m.castShadow = false; return m; }, o = (w, h, d, x, y, z, c, k) => { const m = as(box(hands, .1, .1, .1, x, y, z, c, 0, k), ball, w, h, d); m.castShadow = false; return m; }, SK = 0xd6a582, DK = 0x33363a;
  t(.125, .5, .03, -.1, .33, 0x4a5f6e, 'cloth'); t(.135, .05, .03, -.09, .09, 0x3c4e5b, 'cloth'); o(.105, .12, .14, .025, -.055, .03, SK, 'skin'); for (let i = 0; i < 4; i++) o(.05, .032, .075, -.018, -.005 - i * .027, -.02, SK, 'skin'); o(.035, .035, .1, .06, .01, -.02, SK, 'skin');
  if (id === 'wrench') { b(.045, .52, .03, .02, .17, -.01, 0x8f9aa3); for (const s of [-1, 1]) { const q = b(.05, .15, .045, .02 + s * .06, .47, -.01, 0x8f9aa3); q.rotation.z = -s * .25; } b(.13, .08, .045, .02, .4, -.01, 0x8f9aa3); }
  if (id && !GUNS[id]) { const q = relic(new THREE.Group(), id), big = { fuel: .5, art: .36, parts: .5, radio: .5, rocket: .5 }[id] || .62; q.scale.setScalar(big); q.position.set(.0, -.09, -.16); q.rotation.y = .35; q.traverse(m => { m.castShadow = false; }); hands.add(q); }
  if (id === 'sabre') { b(.03, .05, .04, .02, .0, -.01, 0xf5c543, 0x4a3300); b(.17, .03, .07, .02, .06, -.01, 0xf5c543, 0x4a3300); b(.022, .62, .055, .02, .38, -.01, 0xd9e0e4, 0x20262a, 'metal'); b(.02, .12, .04, .02, .74, .0, 0xd9e0e4, 0x20262a, 'metal').rotation.x = .2; }
  if (id === 'tommy') { t(.032, .5, .02, .08, -.38, DK, 'metal'); b(.07, .09, .36, .02, .05, -.05, 0x4a4e53, 0, 'metal'); b(.06, .1, .28, .02, .0, .25, 0x6b4630).rotation.x = .18; b(.05, .13, .05, .02, -.02, -.3, 0x6b4630); const m = as(b(.1, .1, .1, .02, -.03, -.14, DK, 0, 'metal'), tube, .2, .07, .2); m.rotation.x = Math.PI / 2; }
  if (id === 'carbine') { t(.03, .7, .02, .085, -.35, DK, 'metal'); b(.06, .075, .5, .02, .04, -.12, 0x55663a, 0, 'plain'); b(.06, .11, .32, .02, .005, .24, 0x55663a, 0, 'plain').rotation.x = .16; b(.04, .16, .07, .02, -.05, -.08, DK, 0, 'metal').rotation.x = -.15; b(.01, .03, .02, .02, .11, -.66, DK, 0, 'metal'); }
  if (id === 'pistol' || id === 'goldgun') { const DK = id === 'pistol' ? 0x33363a : 0xe0ae35; const h = b(.045, .17, .07, .02, -.03, .02, 0x5b3a26); h.rotation.x = .3; if (id === 'goldgun') h.material = mat(0xfff1d6); t(.032, .3, .02, .09, -.16, DK, 'metal'); t(.014, .22, .02, .066, -.14, DK, 'metal'); t(.082, .1, .02, .078, -.03, id === 'pistol' ? 0x4a4e53 : 0xb98a22, 'metal'); b(.018, .016, .13, .02, .122, -.03, DK, 0, 'metal'); b(.01, .025, .02, .02, .115, -.3, DK, 0, 'metal'); b(.012, .035, .014, .02, .115, .045, DK, 0, 'metal').rotation.x = -.5; }
  if (id === 'shotgun') { for (const s of [-1, 1]) t(.044, .82, .02 + s * .022, .07, -.35, DK, 'metal'); b(.075, .1, .2, .02, .045, .02, 0x4a4e53, 0, 'metal'); b(.07, .1, .32, .02, .005, .22, 0x6b4630).rotation.x = .18; b(.085, .055, .26, .02, .03, -.3, 0x6b4630); }
  if (id === 'rifle') { t(.03, 1, .02, .085, -.45, DK, 'metal'); b(.06, .075, .62, .02, .04, -.16, 0x6b4630); b(.06, .11, .34, .02, .005, .24, 0x6b4630).rotation.x = .16; t(.05, .27, .02, .15, -.06, DK, 'metal'); for (const z of [-.18, .06]) t(.064, .05, .02, .15, z, DK, 'metal'); t(.014, .09, .07, .085, .06, 0x8f9aa3, 'metal').rotation.z = 1.2; }
  if (['shotgun', 'rifle', 'carbine', 'tommy'].includes(id)) { o(.09, .09, .15, -.02, 0, -.32, SK, 'skin'); const m = t(.115, .5, -.16, -.13, -.13, 0x4a5f6e, 'cloth'); m.rotation.set(1.25, 0, -.55); }
}

/* ---------- sound ---------- */
let AC, eng, engG, master, noiseBuf, muted = false;
function audio() {
  if (AC) return AC.resume();
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = muted ? 0 : loud(); master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    engG = AC.createGain(); engG.gain.value = 0; const lp = AC.createBiquadFilter(); lp.frequency.value = 520; engG.connect(lp); lp.connect(master);
    eng = [1, 1.51, .5].map(k => { const o = AC.createOscillator(); o.type = 'sawtooth'; o.k = k; o.connect(engG); o.start(); return o; });
  } catch (e) { AC = null; }
}
function hiss(f, len, vol, f2 = f) { if (!AC) return; const s = AC.createBufferSource(), g = AC.createGain(), q = AC.createBiquadFilter(), t = AC.currentTime; s.buffer = noiseBuf; s.loop = true; q.type = 'lowpass'; q.frequency.setValueAtTime(f, t); q.frequency.exponentialRampToValueAtTime(f2, t + len); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(q); q.connect(g); g.connect(master); s.start(t, R(.5)); s.stop(t + len); }
function beep(f, f2, len, vol = .2, type = 'square') { if (!AC) return; const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime; o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + len); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g); g.connect(master); o.start(t); o.stop(t + len); }
const bang = (k = 1) => hiss(3200 * k, .25, .7, 200), blast = () => hiss(900, 1.1, 1, 50);
function mute() { muted = !muted; if (master) master.gain.value = muted ? 0 : loud(); $('wave').style.display = muted ? 'none' : ''; }

/* ---------- messages ---------- */
// on touch screens, name the buttons instead of the keys
const tt = s => pad ? s.replace(/\b(Tap|Hit|Give) R\b/gi, `$1 ${pad.y}`).replace(/\bR helps/, `${pad.y} helps`).replace(/Hold F\b/gi, `Hold ${pad.rb}`).replace(/\bSpace\b/g, pad.rt).replace(/\bShift\b/g, pad.lt).replace(/Hold W\b/, 'Push the left stick up').replace('Aim with the mouse', 'Aim with the right stick').replace('drop (Q) something', 'pick an item with the D-pad and press down to drop it').replace('Press its number to hold it', 'Pick its slot with the D-pad').replace('click to', `press ${pad.rt} to`).replace('Q drops it', 'D-pad down drops it') : touch ? s.replace(/\b(Tap|Hit|Give) R\b/gi, '$1 Start').replace(/^R helps/, 'Start helps').replace(/\bR helps/, 'Start helps').replace(/Hold F\b/gi, 'Hold Fire').replace(/\bSpace\b/g, 'Faster').replace(/\bShift\b/g, 'Slower').replace(/Hold W\b/, 'Push the stick up').replace('Aim with the mouse', 'Drag to aim').replace('drop (Q) something', 'tap Drop').replace('Press its number to hold it', 'Tap its slot to hold it').replace('click to', 'tap Use to').replace('Q drops it', 'Drop puts it down') : s;
function alertMsg(t, bad, s = 2.6) { t = tt(t); $('alert').textContent = t; $('alert').className = bad ? 'bad' : ''; alertT = s; }
function say(t, s = 4.5) { if (hosting() && mode === 'fly') cast('say', t); $('line').textContent = tt(t); $('talk').hidden = false; talkT = s; }
function once(k, t) { if (!tips[k]) { tips[k] = 1; say(t, 6); } }

/* ---------- bag ---------- */
const cap = () => S.up.tank ? 140 : 100;
function drawBag() {
  $('bag').innerHTML = S.bag.map((t, i) => { const o = thing(t); return `<button data-i="${i}" class="${o ? 'full' : ''}${i === S.sel ? ' sel' : ''}" aria-pressed="${i === S.sel}" aria-label="Slot ${i + 1}: ${o ? o.n : 'empty'}" title="${o ? o.n : ''}"><small>${i + 1}</small>${o ? o.ic : ''}</button>`; }).join('');
}
function select(i) { i = (i + 8) % 8; if (i === S.sel && $('bag').children.length) return; S.sel = i; if (looking()) { ME.cd = Math.max(ME.cd, .18); ME.kick = .4; beep(500, 420, .04, .06, 'triangle'); } drawBag(); drawGun(); }
function next(d = 1) { for (let k = 1; k < 8; k++) { const i = (S.sel + d * k + 64) % 8; if (S.bag[i]) return select(i); } }
function give(t, amt = 1) {
  if (t === 'ammo') { S.ammo += Math.round(amt * (S.own.mag ? 1.5 : 1)); beep(500, 800, .1); return true; }
  if (ITEMS[t] && ITEMS[t].pay) { S.money += amt; beep(900, 1300, .12); if (t === 'chest') did('chest'); return true; }
  const i = S.bag[S.sel] ? put(t) : (S.bag[S.sel] = t, S.sel); if (i < 0) { alertMsg('Your 8 slots are full. Use, sell or drop (Q) something', true); return false; }
  if (RELICS.includes(t)) did('relic'); if (t === 'crown') did('crown'); beep(420, 840, .12); drawBag(); if (i === S.sel) drawGun(); return true;
}
const mend = (t, j = S.job) => { const k = j === 'mech' ? 1.65 : 1; if (t === 'fuel') S.fuel = Math.min(cap(), S.fuel + 35 * k); if (t === 'parts') S.eng = Math.min(100, S.eng + 30 * k); if (t === 'patch') S.hull = Math.min(100, S.hull + 35 * k); if (t === 'rocket') S.fuel = cap(); if (t === 'goldkit') S.eng = S.hull = 100; };
const aid = (peer, h) => guest() ? ask('aid', peer, h) : cast('aid', peer, h); // heal a friend, or get them up
function aided(h) { if (mode === 'down') { S.hp = 60; ME.vy = 0; setMode('foot'); alertMsg('The medic got you up'); } else if (playing() && h) { S.hp = Math.min(100, S.hp + h); alertMsg('The medic patched you up'); } }
const fix = t => guest() ? ask('fix', t) : mend(t);
function use(i) {
  const t = S.bag[i]; if (!t || paused || mode === 'down') return; const by = mode === 'fly' || mode === 'ride' || Math.hypot(ME.x - P.x, ME.z - P.z) < 9;
  if (GUNS[t]) return looking() ? select(i) : alertMsg('Climb out to use that');
  if (ITEMS[t].v) return alertMsg(`${ITEMS[t].n}: sell it in a town or at a trading post for about $${ITEMS[t].v}`);
  if (t === 'nade') { if (!looking()) return alertMsg('You need both hands on the stick'); const y = ME.yaw + (mode === 'ride' ? P.yaw : 0), d = V(-Math.sin(y) * Math.cos(ME.pitch), Math.sin(ME.pitch), -Math.cos(y) * Math.cos(ME.pitch)), v = d.clone().multiplyScalar(17); v.y += 4; if (mode === 'ride') { v.x -= Math.sin(P.yaw) * P.v; v.z -= Math.cos(P.yaw) * P.v; } lob(V(ME.x, ME.y + 1.6, ME.z).addScaledVector(d, .6), v); }
  else if (t === 'coffee') { ME.fast = 45; alertMsg('Hot coffee! You run faster for 45 seconds'); }
  else if (t === 'med' || t === 'medkit') {
    const heal = t === 'medkit' ? 100 : is('med') ? 80 : 45;
    const near = is('med') ? others().filter(p => { const a = avatars[p.peer], m = p.presence.me; return a && /foot|ride|down/.test(m.m) && num(m.h) < 100 && Math.hypot(a.x - ME.x, a.z - ME.z) < 9; }) : [];
    if (S.hp >= 100 && !near.length) return alertMsg('You are not hurt'); S.hp = Math.min(100, S.hp + heal); near.forEach(p => aid(p.peer, 80)); if (near.length) alertMsg(`Patched up ${near.map(p => avatars[p.peer].n).join(' and ')}`);
  }
  else if (!by) return alertMsg('Stand next to the plane to use this');
  else if (t === 'fuel' || t === 'rocket') { if (S.fuel > cap() - 8) return alertMsg('The tank is full'); fix(t); alertMsg(t === 'rocket' ? 'Tank filled to the top' : 'Fuel added'); if (mode === 'fly' && !P.ground) once('pour', "Pourin' fuel at two hundred feet. Your grandma would have a fit!"); }
  else {
    if (!P.ground && !is('mech')) return alertMsg('Land before you repair the plane');
    if (t === 'parts') { if (S.eng >= 100) return alertMsg('The engine is as good as it gets'); fix(t); alertMsg('Engine repaired'); once('fix', "She hasn't purred like that since 1971."); }
    if (t === 'patch') { if (S.hull >= 100) return alertMsg('The airframe is fine'); fix(t); alertMsg('Holes patched'); }
    if (t === 'goldkit') { if (S.eng >= 100 && S.hull >= 100) return alertMsg('The plane is already perfect'); fix(t); alertMsg('Engine and airframe good as new'); }
  }
  S.bag[i] = null; beep(300, 600, .18, .2, 'triangle'); drawBag(); if (i === S.sel) drawGun();
}
/* grenades fly on the thrower's screen; the host works out who they hit */
let nades = [];
function lob(p, v) { const m = relic(new THREE.Group(), 'nade'); m.position.copy(p); scene.add(m); nades.push({ m, v, t: 1.7 }); hiss(1500, .15, .3, 500); }
function nadeTick(dt) {
  for (const n of [...nades]) {
    const p = n.m.position, f = siteAt(p.z); n.t -= dt; n.v.y -= 18 * dt; const s = n.v.length() * dt, d = n.v.clone().normalize();
    if (s > .001 && ray(p, d, s + .25, f) < s + .2) { n.v.x *= -.3; n.v.z *= -.3; n.v.y = Math.min(n.v.y, 1); } else p.addScaledVector(n.v, dt);
    const g = ground(p.x, p.z) + .06; if (p.y < g) { p.y = g; n.v.y = Math.abs(n.v.y) > 3 ? Math.abs(n.v.y) * .3 : 0; n.v.x *= .5; n.v.z *= .5; } n.m.rotation.x += dt * 9 * Math.min(1, s * 10);
    if (n.t < 0) { scene.remove(n.m); nades.splice(nades.indexOf(n), 1); if (guest()) ask('nade', r1(p.x), r1(p.y), r1(p.z)); else burst(p.x, p.y, p.z); }
  }
}
const pop = (x, y, z) => { boom(x, y + .5, z, .9); blast(); shake = Math.max(shake, .35 - Math.hypot(ME.x - x, ME.z - z) / 90); };
function burst(x, y, z) {
  pop(x, y, z); cast('nade', r1(x), r1(y), r1(z)); const f = siteAt(z), o = V(x, y + .7, z);
  for (const e of f.foes) { if (e.dead) continue; const q = V(e.x, ground(e.x, e.z) + 1.2, e.z).sub(o), l = q.length(); if (l < 60) e.st = 'fight'; if (l < 9 && (l < 1 || ray(o, q.divideScalar(l), l, f) >= l - .4)) { e.hp -= 190 * (1 - l / 11); if (e.hp <= 0) kill(f, e); } }
}
let held = 0; // tap to hold (or use, when it is in your hand or you are flying), press long to drop
$('bag').onclick = e => { const b = e.target.closest('button'); if (b && held !== 2 && !paused) { const i = +b.dataset.i; b.blur(); if (looking() && i !== S.sel) select(i); else { S.sel = i; drawBag(); if (!GUNS[S.bag[i]] || !looking()) use(i); } } held = 0; };
$('bag').onpointerdown = e => { const b = e.target.closest('button'); held = 0; if (b) { clearTimeout($('bag').t); $('bag').t = setTimeout(() => { if (!paused) { held = 2; toss(+b.dataset.i); } }, 550); } };
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('bag').addEventListener(ev, () => clearTimeout($('bag').t));

/* ---------- shop ---------- */
const mine = f => S.bag.reduce((a, t) => a + (t && ITEMS[t] && ITEMS[t].v ? worth(t, f) : 0), 0);
function drawShop() {
  const f = field(), v = mine(f); $('shopn').textContent = f.kind === 'town' ? `${f.name} store` : 'Trading post';
  $('purse').textContent = `${net ? 'Your crew has' : 'You have'} $${S.money}. ` + (f.kind === 'town' ? 'Everyday things are cheaper here, and valuables sell for more.' : 'Upgrades for the plane are only sold at trading posts.');
  $('sell').hidden = !v; $('sell').textContent = `Sell all valuables for $${v}`;
  $('mine').innerHTML = S.bag.some(t => t) ? S.bag.map((t, i) => t ? `<button data-i="${i}">${thing(t).ic}<span>${thing(t).n}</span><b>+$${worth(t, f)}</b></button>` : '').join('') : '<p>Your bag is empty. Look for watches, radios, paintings and gold to sell.</p>';
  let sec = ''; $('wares').innerHTML = WARES.map(([id, c0, d, s], i) => { if (f.kind === 'town' && !STORE.includes(id)) return ''; const c = price(c0, f), own = S.up[id] || S.own[id] || GUNS[id] && S.bag.includes(id), o = thing(id), hd = s !== sec ? `<h4>${sec = s}</h4>` : ''; return `${hd}<button data-i="${i}" ${own || S.money < c ? 'disabled' : ''}>${o ? o.ic : UIC[id]}<span>${o ? o.n : WNAME[id]}<small>${d}</small></span><b>${own ? 'Owned' : '$' + c}</b></button>`; }).join('');
}
function sold(v, keep) { if (guest()) ask('pay', v); S.money += v; S.bag = S.bag.map((t, i) => t && keep(t, i) ? t : null); beep(700, 1400, .2); drawBag(); drawGun(); drawShop(); }
$('sell').onclick = () => sold(mine(field()), t => !(ITEMS[t] && ITEMS[t].v));
$('mine').onclick = e => { const b = e.target.closest('button'); if (b) sold(worth(S.bag[b.dataset.i], field()), (t, i) => i !== +b.dataset.i); };
$('wares').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const id = WARES[b.dataset.i][0], c = price(WARES[b.dataset.i][1], field()); if (S.money < c) return;
  if (thing(id) && !thing(id).auto && full()) { $('purse').textContent = 'Your 8 slots are full. Sell something first.'; return; }
  if (guest()) { b.disabled = true; ask('buy', +b.dataset.i); return; }
  ware(id); S.money -= c; beep(600, 1000, .12); drawShop();
};
function ware(id) {
  if (thing(id)) { give(id, 20); if (GUNS[id] && S.bag.includes(id)) { S.sel = S.bag.indexOf(id); drawBag(); drawGun(); } }
  else if (OWN.includes(id)) S.own[id] = 1; else { S.up[id] = 1; did('up'); if (UPS.every(u => S.up[u])) did('ups'); }
}
$('leave').onclick = () => { $('shop').hidden = true; paused = false; lock(); };

/* ---------- input ---------- */
const K = {}, T = { x: 0, y: 0 }, skid = { id: null, x: 0, y: 0 };
let drag = null;
const playing = () => mode === 'fly' || mode === 'foot' || mode === 'ride' || mode === 'down', looking = () => mode === 'foot' || mode === 'ride';
const idle = () => { for (const k in K) K[k] = false; stickOff(); drag = null; };
const aiming = () => looking() && !paused && !chatting;
let relock = 0, chatting = false;
function lock(again) { // browsers refuse for about a second after Esc, so try once more
  clearTimeout(relock); if (touch || pad || !aiming() || document.pointerLockElement || !cv.requestPointerLock) return;
  const no = () => { if (!again) relock = setTimeout(lock, 1400, true); };
  try { const r = gl.domElement.requestPointerLock(); if (r && r.catch) r.catch(no); } catch (e) { no(); }
}
// the browser grants the lock a moment later: if a menu opened meanwhile, give the cursor straight back
document.addEventListener('pointerlockchange', () => { if (!aiming()) unlock(); });
const unlock = () => { if (document.pointerLockElement) document.exitPointerLock(); };
addEventListener('keydown', e => {
  if (chatting) { if (e.code === 'Escape') { e.preventDefault(); shutChat(); } return; }
  if (!playing() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (net && !paused && !e.repeat && (e.code === 'KeyT' || e.code === 'Enter') && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); return openChat(); }
  if (e.code === 'KeyP' || e.code === 'Escape') { if (!$('shop').hidden) $('leave').click(); else if (!e.repeat) breather(); return; }
  if (e.code === 'KeyE' && !$('shop').hidden && !e.repeat) return $('leave').click();
  if (paused) return;
  if (/Space|Arrow|Tab/.test(e.code)) e.preventDefault();
  K[e.code] = true; if (e.repeat) return;
  act(e.code);
});
addEventListener('keyup', e => { K[e.code] = false; });
addEventListener('blur', () => { for (const k in K) K[k] = false; });
const breather = () => { if (!$('shop').hidden) $('leave').click(); else if ($('over').hidden) pause(); else if (paused && mode !== 'dead' && mode !== 'won') resume(); };
function act(c) {
  if (c === 'KeyE') interact();
  if (c === 'KeyR' && mode === 'fly') crank();
  if (c === 'KeyR' && mode === 'ride' && !P.on) { ask('crank'); hiss(420, .22, .6, 120); }
  if (c === 'KeyM') mute();
  if (c === 'Next' && looking()) next();
  if (c === 'KeyQ' || c === 'KeyG') toss(S.sel);
  if (c === 'Use') use(S.sel);
  if (/^Digit[1-8]$/.test(c)) { const i = +c[5] - 1; select(i); if (mode === 'fly') use(i); }
}
function toss(i) {
  if (S.bag[i] && (mode === 'fly' || mode === 'ride')) return alertMsg('You can only drop things on foot'); if (mode === 'foot' && S.bag[i]) { const t = S.bag[i], f = field(), x = ME.x - Math.sin(ME.yaw) * 1.6, z = ME.z - Math.cos(ME.yaw) * 1.6; if (guest()) ask('drop', t, r1(x), r1(z)); else drop(f, t, x, ground(ME.x, ME.z) + .1, z); S.bag[i] = null; beep(400, 250, .1); drawBag(); if (i === S.sel) drawGun(); }
}
const cv = gl.domElement;
addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && (!touch || pad)) { touch = true; usePad(null); document.body.classList.add('touch'); $('touch').hidden = false; } }, true); // a finger on a screen we took for a mouse
cv.addEventListener('pointerdown', e => { if (!playing() || paused) return; if (chatting) shutChat(); if (e.pointerType === 'touch') { const r = cv.getBoundingClientRect(); if (skid.id === null && e.clientX < r.width * .42 && e.clientY > r.height * .38) { cv.setPointerCapture(e.pointerId); return stickOn(e, e.clientX, e.clientY); } drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; } if (looking()) { if (!document.pointerLockElement) { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; lock(); } K.Fire = true; } else K.Fire = true; });
addEventListener('pointerup', e => { if (drag && drag.id === e.pointerId) drag = null; if (e.pointerType !== 'touch') K.Fire = false; });
addEventListener('pointermove', e => {
  if (!looking() || paused || chatting) return; let dx = 0, dy = 0, k = .0024;
  if (document.pointerLockElement) { dx = e.movementX; dy = e.movementY; } else if (drag && drag.id === e.pointerId) { dx = e.clientX - drag.x; dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; k = .006; }
  k *= sens(); ME.yaw -= clamp(dx, -200, 200) * k; ME.pitch = clamp(ME.pitch - clamp(dy, -200, 200) * k, -1.4, 1.4);
});
for (const [k, c, t] of [['Fire', 'fire', 'Fire'], ['Space', 'up', 'Faster'], ['ShiftLeft', 'slow', 'Slower'], ['Space', 'jump', 'Jump'], ['KeyQ', 'swap', 'Drop'], ['KeyR', 'start', 'Start']]) { const b = document.createElement('button'); b.className = c; b.textContent = t; b.dataset.k = k; $('btns').append(b); }
$('btns').addEventListener('pointerdown', e => { const k = e.target.dataset.k; if (!k || paused) return; e.preventDefault(); e.target.setPointerCapture(e.pointerId); K[k] = true; act(k); if (k === 'Fire') drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; }); // keep aiming with the thumb that shoots
for (const ev of ['pointerup', 'pointercancel']) $('btns').addEventListener(ev, e => { K[e.target.dataset.k] = false; });
/* thumbstick: grab it, or touch anywhere on the lower left and it comes to your thumb */
const RAD = 50;
function stickOn(e, x, y) { Object.assign(skid, { id: e.pointerId, x, y }); const h = $('touch').getBoundingClientRect(), s = $('stick').style; s.left = x - h.left - 62 + 'px'; s.top = y - h.top - 62 + 'px'; s.bottom = 'auto'; stickMove(e); }
function stickMove(e) { if (e.pointerId !== skid.id) return; let x = (e.clientX - skid.x) / RAD, y = (e.clientY - skid.y) / RAD; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } const dead = v => Math.abs(v) < .12 ? 0 : v; T.x = dead(x); T.y = -dead(y); T.run = l > 1.15; $('stick').firstChild.style.transform = `translate(${x * 37}px,${y * 37}px)`; }
function stickOff(e) { if (e && e.pointerId !== skid.id) return; skid.id = null; T.x = T.y = 0; T.run = false; $('stick').firstChild.style.transform = ''; $('stick').removeAttribute('style'); }
$('stick').addEventListener('pointerdown', e => { if (skid.id !== null || paused) return; $('stick').setPointerCapture(e.pointerId); const r = $('stick').getBoundingClientRect(); stickOn(e, r.left + r.width / 2, r.top + r.height / 2); });
addEventListener('pointermove', stickMove); addEventListener('pointerup', stickOff); addEventListener('pointercancel', e => { stickOff(e); if (drag && drag.id === e.pointerId) drag = null; });
let roll = 0, rollT = 0; addEventListener('wheel', e => { if (!aiming() || !$('hud').contains(e.target) && e.target !== gl.domElement) return; const n = performance.now(); if (n - rollT > 250) roll = 0; rollT = n; roll += e.deltaY * (e.deltaMode ? 30 : 1); if (Math.abs(roll) >= 40) { select(S.sel + Math.sign(roll)); roll = 0; } }, { passive: true });
$('prompt').onclick = () => { if (!paused) act('KeyE'); };
if (touch) { addEventListener('contextmenu', e => { if (playing()) e.preventDefault(); }); document.addEventListener('gesturestart', e => e.preventDefault()); }
$('touch').hidden = !touch;
const ax = (a, b) => (K[a] ? 1 : 0) - (K[b] ? 1 : 0);

/* ---------- controllers ---------- */
const padHeld = new Set(); let padStale = new Set(), padWas = [], padRun = false, navT = 0, navDir = '', padT = 0;
function usePad(p) {
  const on = !!p; if (!on && !pad) return; if (on && pad && pad.id === p.id) return;
  const nin = on && /nintendo|switch|joy-?con|057e/i.test(p.id), sony = on && /sony|playstation|dualsense|dualshock|054c/i.test(p.id);
  pad = on ? { id: p.id, a: nin ? 'B' : sony ? 'Cross' : 'A', x: nin ? 'Y' : sony ? 'Square' : 'X', y: nin ? 'X' : sony ? 'Triangle' : 'Y', rt: nin ? 'ZR' : sony ? 'R2' : 'RT', v: nin ? 'Minus' : sony ? 'Share' : 'View', lt: nin ? 'ZL' : sony ? 'L2' : 'LT', rb: nin ? 'R' : sony ? 'R1' : 'RB' } : null;
  document.body.classList.toggle('pad', on); if (on) unlock(); else { for (const k of padHeld) K[k] = false; padHeld.clear(); T.x = T.y = 0; }
}
const padBox = () => ['keys', 'over', 'shop', 'job', 'crew', 'opts', 'badges', 'titles', 'chat'].map($).find(e => !e.hidden && (e.id !== 'over' || paused || mode === 'menu' || mode === 'dead' || mode === 'won'));
function padTargets(box) { return [...(box || document.body).querySelectorAll('button,input,a[href]')].filter(e => !e.disabled && e.offsetParent !== null && (box || !e.closest('#hud,.dlg'))); }
function padMove(box, dir) {
  const l = padTargets(box), c = document.activeElement; if (!l.length) return; if (!l.includes(c)) return focusOn(box ? l.find(e => e.getAttribute('aria-pressed') === 'true') || l[0] : $('play'));
  if (c.type === 'range' && (dir === 'left' || dir === 'right')) { c[dir === 'left' ? 'stepDown' : 'stepUp'](); c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); return; }
  const a = c.getBoundingClientRect(), h = dir === 'left' || dir === 'right', s = dir === 'left' || dir === 'up' ? -1 : 1; let best = null, bd = 1e9;
  for (const e of l) { if (e === c) continue; const b = e.getBoundingClientRect(), along = h ? (s > 0 ? b.left - a.right : a.left - b.right) : (s > 0 ? b.top - a.bottom : a.top - b.bottom); if (along < -4) continue;
    const side = h ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right), off = h ? Math.abs(b.top + b.bottom - a.top - a.bottom) : Math.abs(b.left - a.left); if (h && side > 0) continue; const d = along + side * 3 + off * .1; if (d < bd) { bd = d; best = e; } }
  if (best) focusOn(best); else if (!h) (box ? box.firstElementChild : window).scrollBy(0, s * 120);
}
function focusOn(e) { e.focus(); if (e.scrollIntoView) e.scrollIntoView({ block: 'nearest' }); }
// letters to pick from, for typing a name or crew code without a keyboard
let typing = null;
function typeOn(i) { typing = i; $('keyt').textContent = i.id === 'code' ? 'Crew code' : i.id === 'chatin' ? 'Your message' : 'Your name'; $('keyv').textContent = i.value || ' '; $('keys').hidden = false; $('keyg').querySelector('button').focus(); }
$('keyg').innerHTML = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].map(c => `<button>${c}</button>`).join('') + '<button data-c=" " class="wide">Space</button><button>?</button><button>!</button>';
$('keyg').onclick = e => { const b = e.target.closest('button'); if (b && typing && typing.value.length < typing.maxLength) { const c = b.dataset.c || b.textContent; if (c === ' ' && typing.id === 'code') return; typing.value += typing.id !== 'code' && typing.value ? c.toLowerCase() : c; $('keyv').textContent = typing.value; } };
$('keydel').onclick = () => { typing.value = typing.value.slice(0, -1); $('keyv').textContent = typing.value || ' '; };
$('keyok').onclick = () => { $('keys').hidden = true; typing.dispatchEvent(new Event('input', { bubbles: true })); typing.dispatchEvent(new Event('change', { bubbles: true })); typing.focus(); if (typing.id === 'chatin' && typing.value.trim()) sendChat(typing.value); };
function pollPad(t) {
  if (!navigator.getGamepads) return; let p = null; try { for (const g of navigator.getGamepads()) if (g && g.connected !== false && g.buttons.length > 9) { const used = g.buttons.some(b => b.pressed) || g.axes.slice(0, 4).some(v => Math.abs(v) > .5); if (used || (pad && pad.id === g.id && !p)) p = g; if (used) break; } } catch (e) { return; }
  const dt = Math.min(.05, (t - padT) / 1000 || 0); padT = t; if (!p) { if (pad) usePad(null); return; } usePad(p);
  const B = i => { const b = p.buttons[i]; return !!b && (b.pressed || b.value > .4); }, dead = v => Math.abs(v = v || 0) < .18 ? 0 : (v - Math.sign(v) * .18) / .82, now = p.buttons.map((_, i) => B(i)), hit = i => now[i] && !padWas[i], lx = dead(p.axes[0]), ly = dead(p.axes[1]), box = padBox();
  if (!playing() || paused || box) {
    for (const k of padHeld) K[k] = false; padHeld.clear(); if (playing()) T.x = T.y = 0; padStale = new Set(now.map((v, i) => v ? i : -1)); padRun = false;
    const d = now[12] || ly < -.5 ? 'up' : now[13] || ly > .5 ? 'down' : now[14] || lx < -.5 ? 'left' : now[15] || lx > .5 ? 'right' : '';
    if (d && (d !== navDir || t > navT)) { padMove(box, d); navT = t + (d === navDir ? 130 : 380); } navDir = d;
    const ry = dead(p.axes[3]); if (ry) (box ? box.firstElementChild : window).scrollBy(0, ry * 900 * dt);
    if (hit(0)) { const e = document.activeElement; if (!padTargets(box).includes(e)) padMove(box, 'down'); else if (/^(nick|code|chatin)$/.test(e.id)) typeOn(e); else e.click(); }
    else if (hit(1) && box) { const b = box.querySelector('#keyok,#leave,#jobx,#crewx,#optx,#badgex,#titlex,#chatx'); if (b) b.click(); else if (playing() && paused) resume(); }
    else if (hit(9) && playing() && box && box.id !== 'keys') breather();
  } else {
    for (const i of padStale) if (!now[i]) padStale.delete(i);
    const on = i => now[i] && !padStale.has(i), fly = mode === 'fly', want = new Set(), put = (i, k) => { if (on(i)) want.add(k); };
    put(2, 'KeyE'); put(3, fly || mode === 'ride' ? 'KeyR' : 'Next'); if (!fly) put(4, 'Next');
    if (fly) { put(7, 'Space'); put(6, 'ShiftLeft'); put(5, 'Fire'); put(0, 'Fire'); } else { put(7, 'Fire'); put(5, 'Fire'); put(0, 'Space'); put(6, 'ShiftLeft'); if (hit(10)) padRun = !padRun; if (Math.hypot(lx, ly) < .3) padRun = false; if (padRun) want.add('ShiftLeft'); }
    for (const k of [...padHeld]) if (!want.has(k)) { K[k] = false; padHeld.delete(k); } for (const k of want) if (!padHeld.has(k)) { padHeld.add(k); K[k] = true; act(k); }
    if (skid.id === null) { T.x = lx; T.y = -ly; T.run = false; }
    if (looking()) { const e = v => v * (.35 + .65 * Math.abs(v)); ME.yaw -= e(dead(p.axes[2])) * 3.1 * sens() * dt; ME.pitch = clamp(ME.pitch - e(dead(p.axes[3])) * 2 * sens() * dt, -1.4, 1.4); }
    if (hit(15)) select(S.sel + 1); if (hit(14)) select(S.sel - 1); if (hit(12)) act('Use'); if (hit(13)) toss(S.sel);
    if (hit(8) && net) openChat(); else if (hit(9) || hit(8)) breather();
  }
  padWas = now;
}
// on a console the B button also means "back a page": stay in the game instead
addEventListener('popstate', () => { if (!playing()) return; history.pushState({ rb: 1 }, ''); if (!paused) breather(); });

/* ---------- helpers ---------- */
const field = (z = mode === 'fly' ? P.z : ME.z) => siteAt(z);
const night = () => { const h = Math.sin((S.time - .25) * Math.PI * 2); return 1 - smooth(-.12, .2, h); };
function ray(o, d, max, f) { // nearest wall along a ray
  let best = max;
  for (const b of f.walls) {
    let a = 0, c = best;
    for (const [k, l, h] of [['x', b.x0, b.x1], ['y', b.y0, b.y1], ['z', b.z0, b.z1]]) { const i = 1 / (d[k] || 1e-9); let p = (l - o[k]) * i, q = (h - o[k]) * i; if (p > q) [p, q] = [q, p]; a = Math.max(a, p); c = Math.min(c, q); if (a > c) break; }
    if (a <= c && a < best) best = a;
  }
  return best;
}
function slide(o, r, h, f, y = 0) {
  for (const b of f.walls) { if (y > b.y1 - .3 || y + h < b.y0) continue; const nx = clamp(o.x, b.x0, b.x1), nz = clamp(o.z, b.z0, b.z1), dx = o.x - nx, dz = o.z - nz, d = Math.hypot(dx, dz);
    if (d >= r) continue; if (d > .001) { o.x = nx + dx / d * r; o.z = nz + dz / d * r; } else { const e = [o.x - b.x0, b.x1 - o.x, o.z - b.z0, b.z1 - o.z], m = Math.min(...e); if (m === e[0]) o.x = b.x0 - r; else if (m === e[1]) o.x = b.x1 + r; else if (m === e[2]) o.z = b.z0 - r; else o.z = b.z1 + r; } }
}
function hitPlane(d, why) { if (!playing() || frozen()) return; d *= dif().hurt * (S.up.armor ? .7 : 1); if (!guest()) S.hull -= d; hurt = Math.min(1, hurt + d / 18); shake = Math.min(1, shake + d / 20); if (S.hull <= 0 && !guest()) die(why); }
function hitMe(d, why) { if (mode !== 'foot') return; d *= dif().hurt * (S.own.vest ? .75 : 1); S.hp -= d; hurt = Math.min(1, hurt + d / 15); hiss(500, .15, .5, 120); if (S.hp <= 0) { S.hp = 0; if (guest() || others().some(p => /foot|ride/.test(p.presence.me.m))) { ME.down = 10; setMode('down'); unlockSoon(); } else die(why); } }
const unlockSoon = () => { $('prompt').textContent = ''; near = null; };

/* ---------- flow ---------- */
function begin(from, menuNext) {
  audio(); S = from ? { ...fresh(), ...JSON.parse(JSON.stringify(from)) } : { ...fresh(), money: purse(), lvl: level };
  S.job = !net && from && JOBS[from.job] ? from.job : job; if (!from) kit();
  useMap(nextMap); nextMap = (map + 1 + Math.floor(Math.random() * 9)) % 10; if (net) { net.run++; net.dead = ''; }
  const f = FIELDS[S.at]; SITES.forEach(q => q.i !== LAST && build(q));
  S.hp = Math.max(S.hp, 60); S.hull = Math.max(S.hull, 30); S.front = Math.max(S.front, f.z + 1300);
  Object.assign(P, { x: f.x, y: ground(f.x, f.z + 170) + 1.9, z: f.z + 170, yaw: 0, pitch: 0, roll: 0, v: 0, thr: 0, on: false, heat: 20, ground: true, air: 0, taps: 0 });
  Object.assign(ME, { x: f.x + 13, y: 0, z: f.z + 177, yaw: .85, pitch: -.03, vy: 0, inv: 0 });
  clearAir(); tips = {}; jetT = 26; raidT = 20; ME.shots = 0; plane.visible = true; flakZones.forEach(z => { z.said = 0; }); quitDone = S.at > 0; hurt = shake = 0;
  gramps.position.set(f.x + 5.5, 0, f.z + 168); gramps.rotation.y = -2.4;
  warm(); openGame(); setMode('foot'); drawBag(); drawGun(); fit(); if (!menuNext) lock(); alertMsg(`${dif().n}. Seed ${map + 1} of 10`, false, 4);
  seenK = -1; $('fade').style.opacity = 0; say(S.at ? "Back on our feet. Let's get her fueled up." : "There's the front line, kid. Grab those fuel cans. This old bird's our only way out.", 8);
}
function openGame() { if (pad || xbox) history.pushState({ rb: 1 }, ''); if ((touch || xbox) && !ipad && !tesla && !nintendo && !document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); document.body.classList.add('playing'); scrollTo(0, 0); $('hud').hidden = false; $('over').hidden = $('shop').hidden = $('crew').hidden = $('job').hidden = true; idle(); paused = false; }
function clearAir() { for (const l of [jets, shots, flak]) l.forEach(o => scene.remove(o.m)); jets = []; shots = []; flak = []; nades.forEach(n => scene.remove(n.m)); nades = []; }
function setMode(m) { mode = m; const up = m === 'fly' || m === 'ride'; hands.visible = looking(); $('hud').classList.toggle('inplane', up); $('panel').hidden = !up; $('cross').hidden = !looking(); $('body').hidden = m === 'fly'; K.Fire = false; }
let manned = true;
function dress() { // who is sitting in the plane
  const m = guest() && mode !== 'menu' ? net.hm : mode; if (m === 'foot' || m === 'down') manned = false; else if (m === 'fly' || m === 'won' || m === 'menu') manned = true;
  pilot.visible = gramps2.visible = manned; gramps.visible = !manned; if (guest() && !manned) { gramps.position.set(P.x - Math.cos(P.yaw) * 3.4, ground(P.x, P.z), P.z + Math.sin(P.yaw) * 3.4); gramps.rotation.y = P.yaw; }
}
function dialog(t, p, bs) { $('ot').textContent = t; $('op').textContent = p; $('ob').innerHTML = ''; for (const [l, fn, alt] of bs) { const b = document.createElement('button'); b.textContent = l; if (alt) b.className = 'alt'; b.onclick = fn; $('ob').append(b); } $('over').hidden = false; $('shop').hidden = true; paused = true; idle(); unlock(); $('ob').firstChild.focus(); }
function resume() { $('over').hidden = true; paused = false; lock(); }
function pause() { if (net && net.role === 'host' && direct()) return invite(); dialog(net ? 'Taking a break' : 'Paused', net ? 'Your crew is still playing, so be quick.' : 'Runs are not saved. If you quit or close the page this run is over, but you keep your money.', [['Keep going', resume], [net ? 'Leave the crew' : 'Quit to the title', menu, 1]]); }
function die(why) {
  if (mode === 'dead') return; const fly = mode === 'fly'; mode = 'dead'; bankNow(); if (net) net.dead = why; if (fly) { boom(P.x, P.y, P.z, 1.6); blast(); plane.visible = false; }
  setTimeout(() => { if (mode === 'dead') dialog('You didn\'t make it', `${why} You got ${Math.round(clamp(-(fly ? P.z : ME.z), 0, END) / 100)} km out of ${END / 100}.`, [[bank > 20 ? `Start over with $${bank}` : 'Start over', () => pickJob(() => { plane.visible = true; begin(); })], ['Title screen', menu, 1]]); }, fly ? 1300 : 500);
}
const made = () => { did('haven'); if (S.lvl === 'hard' || S.lvl === 'nite') did('hard'); if (S.lvl === 'nite') did('nite'); };
function win() {
  mode = 'won'; made(); bankNow(); [392, 494, 587, 784].forEach((f, i) => setTimeout(() => beep(f, f, .35, .2, 'triangle'), i * 170));
  say("Sixty years old and she still got us here. Told you!", 9);
  setTimeout(() => dialog('You reached Haven City', `Grandpa's 1963 plane made it all ${END / 100} km on ${dif().n} in ${Math.floor(S.secs / 60)} min ${Math.round(S.secs % 60)} s, with ${Math.round(S.fuel)}% fuel, ${Math.round(S.hull)}% of an airframe and $${S.money}. You beat ${S.kills} enemies on the way. The money is yours for the next run.`, [['Fly it again', () => pickJob(() => begin())], ['Title screen', menu, 1]]), 3200);
}
function menu() { bankNow(); leaveCrew(); $('job').hidden = true; mode = 'menu'; paused = false; plane.visible = true; document.body.classList.remove('playing'); $('hud').hidden = $('over').hidden = true; $('shop').hidden = true; hands.visible = false; unlock(); clearAir(); if (touch && document.fullscreenElement) document.exitFullscreen().catch(() => {}); if (engG) engG.gain.value = 0; fit(); }

const gotTip = t => { if (t === 'fuel') once('can', 'Good. Press its number to hold it, stand by the plane and click to pour it in.'); else if (!thing(t).v && !thing(t).pay && !thing(t).auto) once('slot', 'Press its number to hold it, then click to use it. Q drops it.'); if (ITEMS[t] && ITEMS[t].v) once('val', 'Hang on to that. A trader will pay for it.'); };
function take(o) {
  const f = field();
  if (guest()) { if (!thing(o.type).auto && !thing(o.type).pay && full()) return give(o.type); if (o.wait > performance.now()) return; o.wait = performance.now() + 900; ask('take', f.i, o.id); return; }
  if (give(o.type, o.amt)) { unloot(f, o); gotTip(o.type); if (thing(o.type).auto || thing(o.type).pay) alertMsg(thing(o.type).pay ? `+$${o.amt}` : `+${o.amt} ammo`, false, 1); }
}
function interact() {
  if (mode === 'fly' || mode === 'ride') {
    if (!P.ground || P.v > 3) return alertMsg('Land and stop before you climb out');
    ME.x = P.x + Math.cos(P.yaw) * 4; ME.z = P.z - Math.sin(P.yaw) * 4; ME.y = ground(ME.x, ME.z); ME.yaw = P.yaw; ME.pitch = 0; ME.vy = 0; if (mode === 'ride') { const q = seatPos(seatOf(net.me)); ME.x = q.x + (q.x - P.x) * .6; ME.z = q.z + (q.z - P.z) * .6 + .5; ME.y = ground(ME.x, ME.z); setMode('foot'); lock(); return; } P.on = false; P.thr = 0; P.v = 0;
    gramps.position.set(P.x - Math.cos(P.yaw) * 3.4, ME.y, P.z + Math.sin(P.yaw) * 3.4); gramps.rotation.y = P.yaw; setMode('foot'); lock(); return;
  }
  if (mode !== 'foot' || !near) return;
  if (near.k === 'loot') take(near.o);
  if (near.k === 'talk') { beep(260, 340, .12, .12, 'triangle'); return alertMsg(`"${near.p.t}"`, false, 5); }
  if (near.k === 'in' || near.k === 'out') return useDoor(field(), near.k === 'in');
  if (near.k === 'mate') { aid(near.peer, 0); did('save'); beep(300, 600, .18, .2, 'triangle'); }
  if (near.k === 'shop') { paused = true; idle(); unlock(); drawShop(); $('shop').hidden = false; $('shop').firstChild.scrollTop = 0; $('leave').focus(); }
  if (near.k === 'plane' && guest()) return ride();
  if (near.k === 'plane') { setMode('fly'); unlock(); P.on = false; P.taps = 2; say(S.fuel < 25 ? "Tank's awful low. You sure, kid?" : 'Tap R to crank her, then hold Space for throttle.', 6); }
}
function crank(n = is('mech') ? 2 : 1) {
  if (P.on) return; if (S.fuel <= 0) { alertMsg('The tank is empty. Use a fuel can', true); return hiss(300, .2, .3); }
  P.taps -= n; P.spin += 2; hiss(420, .22, .6, 120); puff(P.x, P.y, P.z, 0, 2, 3, .8, 2, 1, 0x3a3230);
  if (P.taps <= 0) { P.on = true; P.air = Math.min(P.air, 0); P.grace = 14; alertMsg('Engine running'); beep(60, 130, .5, .3, 'sawtooth'); } else alertMsg('Again! Tap R', true, 1.4);
}

/* ---------- flying ---------- */
function fly(dt) {
  const ix = clamp(ax('KeyD', 'KeyA') + ax('ArrowRight', 'ArrowLeft') + T.x, -1, 1), iy = clamp(ax('KeyW', 'KeyS') + ax('ArrowUp', 'ArrowDown') + T.y, -1, 1);
  P.thr = clamp(P.thr + ((K.Space ? .6 : 0) - (K.ShiftLeft || K.ShiftRight ? .75 : 0)) * dt, 0, 1);
  if (P.on) { S.fuel -= (.25 + .72 * P.thr) * dif().burn * (S.up.saver ? .8 : 1) * dt; if (S.fuel <= 0) { S.fuel = 0; P.on = false; P.taps = 2; alertMsg('Out of fuel!', true, 4); once('dry', "We're a glider now! Keep the nose down a touch and find somewhere flat."); } }
  const pw = P.on ? (.6 + .4 * S.eng / 100) * (S.up.prop ? 1.15 : 1) : 0;
  P.heat += ((P.on ? 18 + P.thr ** 2 * (S.up.cool ? 66 : 96) : 12) - P.heat) * dt * .06;
  if (P.heat > 90) { S.eng = Math.max(3, S.eng - 1.3 * dt); once('hot', "She's cookin'! Ease off with Shift!"); }
  if (P.on) S.eng = Math.max(3, S.eng - .06 * dt);
  P.grace = (P.grace || 0) - dt;
  if (P.on && !P.ground) {
    P.air += dt;
    const risk = (100 - S.eng) / 100 * .03 + (P.heat > 90 ? .05 : 0);
    if (P.grace < 0 && (R() < risk * dt || (!quitDone && P.z < -1150))) { quitDone = true; P.on = false; P.taps = 2 + Math.round(R(1, 2 + (100 - S.eng) / 28)); hiss(700, .5, .9, 80); boom(P.x - Math.sin(P.yaw) * 3, P.y, P.z - Math.cos(P.yaw) * 3, .35); say(pick(['She always does that! Hit R!', 'Engine quit! Give R some love!', "Don't panic. Tap R. Okay, panic a little."]), 4); }
  }
  let acc = pw * P.thr * 16 - .0036 * P.v * P.v - 9 * Math.sin(P.pitch), gy = ground(P.x, P.z);
  const f = field(), strip = Math.abs(P.x - f.x) < f.hw && Math.abs(P.z - f.z) < f.hl, was = P.gh === undefined ? gy : P.gh; P.gh = gy; let base = gy + 1.92;
  if (P.ground) {
    acc = pw * P.thr * 6.5 - .0015 * P.v * P.v - (P.v > .2 ? (strip ? .5 : 1.3) + (P.thr < .06 ? 8 : 0) : 0);
    P.v = Math.max(0, P.v + acc * dt); if (P.v < .4 && P.thr < .06) P.v = 0;
    P.yaw -= ix * clamp(P.v / 6, 0, 1) * lerp(.9, .35, clamp(P.v / 30, 0, 1)) * dt; P.roll = lerp(P.roll, 0, dt * 8); P.pitch = lerp(P.pitch, .07 * (1 - clamp(P.v / 20, 0, 1)), dt * 5); P.y = base;
    if (!strip && P.v > 16 && !S.up.tires) { hitPlane(1.6 * dt, 'The plane shook apart on rough ground.'); shake = Math.max(shake, .2); }
    if (P.v > 26 && iy > 0) { P.ground = false; did('air'); P.y += .4; P.pitch = .1; P.vy = 2; if (!P.air) P.air = .01; once('up', "Wheels up! Follow the yellow marker. Ease the throttle back or she'll overheat."); }
    if (P.v > 27) once('pull', 'Now! Hold W to lift off!');
  } else {
    P.v = clamp(P.v + acc * dt, 4, 95);
    const soft = 1 - .35 * (1 - S.hull / 100), stall = P.v < 23;
    P.roll = lerp(P.roll, -ix * .85 + (S.hull < 45 ? Math.sin(S.secs * .9) * .16 : 0), dt * 2.6 * soft); P.yaw += P.roll * .75 * dt;
    let tp = iy * .5; if (stall) tp = Math.min(tp, -.35); if (P.y > 250) tp = Math.min(tp, -.05); P.pitch = lerp(P.pitch, tp, dt * 1.9 * soft);
    if (stall) { $('alert').textContent !== 'Stalling! Nose down' && alertMsg('Stalling! Nose down', true, 1); }
    P.vy = Math.sin(P.pitch) * P.v - Math.max(0, 27 - P.v) * .65 - (P.on ? 0 : 1);
    if (Math.round(bio(P.z)) === 4) { P.x += Math.sin(S.secs * .5) * 5 * dt; P.vy += Math.sin(S.secs * 1.7) * 1.6; }
    P.y += P.vy * dt;
    if (P.y <= base) {
      const hit = (gy - was) / dt - P.vy, wet = gy < WATER + .5;
      if (wet || hit > (S.up.tires ? 16 : 13) || Math.abs(P.roll) > .75) { S.hull = 0; return die(wet ? 'The plane went into the water.' : hit > 30 ? 'You flew into a hillside.' : 'You hit the ground too hard.'); }
      P.ground = true; P.y = base; if (hit > 0 && hit < 1.6 && P.air > 8) did('soft'); hiss(700, .3, .6, 100); if (hit > 5) { hitPlane((hit - 5) * (S.up.tires ? 2.5 : 5), 'The plane broke up on landing.'); say('That was a landing? Felt like a crash with extra steps.'); } else if (hit > 0) once('soft', 'Smooth! Hold Shift to brake.');
    } else if (P.y < WATER + 1.5 && gy < WATER) { S.hull = 0; return die('The plane went into the water.'); }
  }
  const c = Math.cos(P.pitch); P.x += -Math.sin(P.yaw) * c * P.v * dt; P.z += -Math.cos(P.yaw) * c * P.v * dt;
  if (Math.abs(P.x) > 820) { P.x = clamp(P.x, -820, 820); alertMsg('Mountains! Turn back to the valley', true, 1); }
  P.z = clamp(P.z, -END - 1300, 1350);
  P.bump -= dt;
  for (const b of f.walls) if (P.x > b.x0 - 2.5 && P.x < b.x1 + 2.5 && P.z > b.z0 - 2.5 && P.z < b.z1 + 2.5 && P.y - 1.5 < b.y1 && P.y + 1.5 > b.y0) { if (P.v > 14) { S.hull = 0; return die('You hit a building.'); } P.x += Math.sin(P.yaw) * P.v * dt * 1.2; P.z += Math.cos(P.yaw) * P.v * dt * 1.2; P.v *= .5; }
  if (P.bump < 0 && !P.ground) for (const t of trees) { if (t.z > P.z + 5) continue; if (t.z < P.z - 5) break; if (Math.abs(t.x - P.x) < 5 && P.y - 1.5 < t.top) { P.bump = 1.2; P.v *= .8; boom(P.x, P.y - 1, P.z, .4); hiss(1500, .3, .8, 100); hitPlane(18, 'You clipped the trees.'); say('Trees! Those are trees!'); break; } }
  // arrivals
  if (f.i > LAST && P.ground && P.v < 1.5 && !tips['t' + f.i] && Math.abs(P.z - f.z) < 230 && Math.abs(P.x - f.x) < 90) { tips['t' + f.i] = 1; if (f.kind === 'ghost') did('ghost'); tell(f.kind === 'town' ? `Welcome to ${f.name}` : `${f.name}. Nobody home`); beep(520, 780, .25, .2, 'triangle'); say(f.kind === 'town' ? 'Decent folks here. The store under the blue awning buys and sells.' : 'Everyone left in a hurry. Check the houses, and watch for raiders.', 6); }
  if (P.ground && P.v < 1.5 && f.i <= LAST && f.i > S.at && Math.abs(P.z - f.z) < 330 && Math.abs(P.x - f.x) < 160) {
    S.at = f.i; did('land'); if (f.i === LAST) return win(); alertMsg(`Landed at ${f.name}`); beep(520, 1040, .3, .2, 'triangle');
    say(f.kind === 'enemy' ? 'Raiders hold this one. Keep your head down and grab the fuel.' : 'Trading post by the striped roof. See what they\'ve got.', 6);
  }
  if (!P.ground && f.i > LAST && P.z - f.z > 0 && P.z - f.z < 700) once('near' + f.i, f.kind === 'town' ? `${f.name} coming up. Small town, good store. Want to stop?` : `${f.name} coming up. Been empty for months. Might be loot down there.`);
  if (!P.ground && f.i <= LAST && f.i > S.at && P.z - f.z > 0 && P.z - f.z < 1000) once('land' + f.i, `${f.name} ahead. Cut the throttle, line up, come in gentle.`);
  air(dt); plane.position.set(P.x, P.y, P.z); plane.rotation.set(P.pitch, P.yaw, P.roll);
}
const flakG = new THREE.SphereGeometry(1, 8, 6);
function flakAt(p) { const m = new THREE.Mesh(flakG, new THREE.MeshBasicMaterial({ color: 0xff4a20, transparent: true, opacity: .45, depthWrite: false })); m.position.copy(p); scene.add(m); flak.push({ m, t: 1.25 }); }
const shotM = new THREE.MeshBasicMaterial({ color: 0xff5a30 });
function shotAt(p, v) { const m = new THREE.Mesh(cube, shotM); m.scale.set(.25, .25, 4); m.position.copy(p); m.lookAt(p.clone().add(v)); scene.add(m); shots.push({ m, v, t: 2.2 }); hiss(2400, .08, .22, 500); }
const tell = (t, bad, s) => { alertMsg(t, bad, s); cast('msg', t, bad ? 1 : 0); };
function air(dt) {
  const leg = -P.z / LEG; if (P.ground) return; const alt = P.y - ground(P.x, P.z);
  const fw = V(-Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), -Math.cos(P.yaw) * Math.cos(P.pitch)), me = V(P.x, P.y, P.z);
  // flak
  const zn = flakZones.find(z => Math.abs(z.z - P.z) < z.r);
  if (zn && alt > 48) {
    if (!zn.said) { zn.said = 1; tell('Flak guns! Fly low', true, 3); say('They can\'t aim down in the weeds. Get low!'); }
    flakT -= dt; if (flakT < 0) { flakT = R(.45, 1) - leg * .05; const q = me.clone().addScaledVector(fw, P.v * 1.25).add(V(R(-26, 26), R(-16, 16), R(-18, 18))); flakAt(q); cast('flak', r1(q.x), r1(q.y), r1(q.z)); }
  }
  // fighters
  jetT -= dt; if (jetT < 0 && leg > .85 && Math.abs(P.z + Math.round(leg) * LEG) > 700 && jets.length < (leg > 3 ? 2 : 1)) { jetT = (R(32, 44) - leg * 2) * dif().gap; const m = jetMesh(), s = R() > .5 ? 1 : -1; m.position.set(P.x + s * 260, P.y + 60, P.z - 520); jets.push({ id: jid++, m, d: V(0, 0, 1), hp: 70 * dif().foe, t: 0, cd: 1, off: 0, side: s }); tell('Enemy fighter!', true); once('jet', 'Fighter! Hold F and I\'ll give him both barrels!'); }
  P.cd -= dt;
  if (K.KeyF || K.Fire) { let b = null, bd = S.up.belt ? 270 : 190; for (const j of jets) { const d = j.m.position.distanceTo(me); if (d < bd) { bd = d; b = j; } }
    if (P.cd < 0 && b) { if (S.ammo < 1) { P.cd = 1; alertMsg('No ammo left', true, 1); } else { P.cd = S.up.belt ? .13 : .6; if (!S.up.belt || R() < .4) S.ammo--; bang(.8); const from = me.clone().add(V(0, 1.8, 0)), hit = R() < .85 - bd / 600, to = b.m.position.clone(); if (!hit) to.add(V(R(-9, 9), R(-9, 9), R(-9, 9))); tracer(from, to, 0xffd97a, .16); cast('gun', r1(to.x), r1(to.y), r1(to.z)); if (hit) { b.hp -= (S.up.belt ? 11 : 26) * (is('gun') ? 1.35 : 1); puff(to.x, to.y, to.z, 0, 0, 0, 1, 4, .4, 0xffc04d); } } } else if (P.cd < 0 && !b) { P.cd = .8; if (jets.length) alertMsg('Too far. Let him come closer', false, 1); } }
}
function airTick(dt) {
  const me = V(P.x, P.y, P.z), fly = mode === 'fly' || mode === 'ride';
  for (const k of [...flak]) { k.t -= dt; k.m.scale.setScalar(3 + (1.25 - k.t) * 9); if (k.t < 0) { const p = k.m.position; boom(p.x, p.y, p.z, 1.1); blast(); const d = p.distanceTo(me); if (fly && d < 21) hitPlane(lerp(9, 3, d / 21), 'Flak brought the plane down.'); scene.remove(k.m); flak.splice(flak.indexOf(k), 1); } }
  if (!guest()) for (const j of [...jets]) {
    j.t += dt; j.cd -= dt; j.off -= dt; const p = j.m.position, to = me.clone().sub(p), dist = to.length(); if (dist < 55 && j.off < 0) j.off = R(3, 4.5);
    const goal = j.t > 38 || !fly || P.ground ? V(j.side * 900, 500, p.z - 900) : j.off > 0 ? me.clone().add(V(j.side * 150, 45, 170)) : me; j.d.lerp(goal.clone().sub(p).normalize(), dt * 1.5).normalize();
    p.addScaledVector(j.d, (j.off > 0 ? 72 : Math.max(56, P.v + 12)) * dt); const g = ground(p.x, p.z) + 12; if (p.y < g) p.y = g;
    j.m.lookAt(p.clone().sub(j.d)); j.m.rotateZ(j.off > 0 ? j.side * .7 : 0);
    if (fly && j.off < 0 && j.cd < 0 && dist < 330 && j.d.dot(to.normalize()) > .94) { j.b = (j.b || 0) + 1; j.cd = j.b % 7 ? .13 : 1.5; const v = me.clone().addScaledVector(V(-Math.sin(P.yaw), P.vy / 60 || 0, -Math.cos(P.yaw)), P.v * dist / 190).add(V(R(-6, 6), R(-5, 5), R(-6, 6))).sub(p).normalize().multiplyScalar(190); shotAt(p, v); cast('shot', r1(p.x), r1(p.y), r1(p.z), r1(v.x), r1(v.y), r1(v.z)); }
    if (j.hp < 40 && R() < .5) puff(p.x, p.y, p.z, 0, 1, 0, 1.4, 3, 1, 0x3a3230);
    if (j.hp <= 0) { boom(p.x, p.y, p.z, 1.6); blast(); S.kills++; both('jet'); S.money += 25; tell('Fighter down! +$25'); say(pick(['Got him! Still got it!', "That's for my barn!"])); }
    if (j.hp <= 0 || j.t > 48) { scene.remove(j.m); jets.splice(jets.indexOf(j), 1); }
  }
  for (const s of [...shots]) { s.t -= dt; s.m.position.addScaledVector(s.v, dt); const hit = fly && s.m.position.distanceTo(me) < 3.8; if (hit) { hitPlane(2, 'An enemy fighter shot you down.'); hiss(1800, .1, .5, 300); } if (hit || s.t < 0) { scene.remove(s.m); shots.splice(shots.indexOf(s), 1); } }
}

/* ---------- on foot ---------- */
function foot(dt) {
  const f = field(), fx = clamp(ax('KeyD', 'KeyA') + T.x, -1, 1), fz = clamp(ax('KeyW', 'KeyS') + ax('ArrowUp', 'ArrowDown') + T.y, -1, 1), run = K.ShiftLeft || K.ShiftRight || T.run, sp = (run ? 11 : 7) * (S.own.boots ? 1.18 : 1) * ((ME.fast = (ME.fast || 0) - dt) > 0 ? 1.25 : 1) / Math.max(1, Math.hypot(fx, fz));
  ME.yaw += ax('ArrowLeft', 'ArrowRight') * 2.3 * sens() * dt;
  const s = Math.sin(ME.yaw), c = Math.cos(ME.yaw); ME.x += (fx * c - fz * s) * sp * dt; ME.z += (-fx * s - fz * c) * sp * dt; if (!deep(ME.x)) ME.x = clamp(ME.x, -800, 800); slide(ME, .5, 1.8, f, ME.y);
  let g = ground(ME.x, ME.z); for (const b of f.walls) if (ME.x > b.x0 - .3 && ME.x < b.x1 + .3 && ME.z > b.z0 - .3 && ME.z < b.z1 + .3 && ME.y >= b.y1 - .35) g = Math.max(g, b.y1);
  g = Math.max(g, WATER - .6); ME.vy -= 22 * dt; ME.y += ME.vy * dt; if (ME.y <= g) { ME.y = g; ME.vy = K.Space ? 7.6 : 0; } else if (ME.vy <= 0 && ME.y - g < .35) ME.y = g;
  const mv = Math.hypot(fx, fz); ME.bob += mv * sp * dt * 1.1; ME.run = run && mv;
  // what's in reach
  near = null; let bd = 3.4; const eye = V(ME.x, ME.y + 1.75, ME.z), dir = V(-s * Math.cos(ME.pitch), Math.sin(ME.pitch), -c * Math.cos(ME.pitch));
  for (const o of f.loot) { const d = V(o.x, o.y + .3, o.z).sub(eye), l = d.length(); if (l < 3.6 && (d.dot(dir) / l > .72 || l < 2) && l < bd) { bd = l; near = { k: 'loot', o, t: o.type === 'safe' ? 'Open the old safe' : o.type === 'chest' ? 'Open the war chest' : `Take ${thing(o.type).n.toLowerCase().replace('grandpa', 'Grandpa')}` }; } if (thing(o.type).auto && l < 2.2) { take(o); near = null; break; } }
  if (is('med')) for (const p of others()) { const a = avatars[p.peer]; if (a && p.presence.me.m === 'down' && Math.hypot(a.x - ME.x, a.z - ME.z) < 3.6) near = { k: 'mate', peer: p.peer, t: `Help ${a.n} up` }; }
  if (!near && f.den) { const d = f.den; if (Math.hypot(ME.x - d.x, ME.z - d.z) < 2.8) near = { k: 'in', t: 'Enter the dungeon' }; if (Math.hypot(ME.x - d.ox, ME.z - d.oz) < 2.4) near = { k: 'out', t: 'Climb back out' }; if (Math.abs(ME.z - f.z) < 260 && !deep(ME.x)) once('den' + f.i, f.i === 1 ? 'See that stone doorway past the houses? A dungeon. Good loot down there, and bad company.' : 'There\'s a dungeon here too. Look for the stone doorway with the two lamps.'); }
  if (!near && f.trader && Math.hypot(ME.x - f.trader.x - 3, ME.z - f.trader.z) < 5.5) near = { k: 'shop', t: 'Buy and sell' };
  if (!near && f.folk) for (const p of f.folk) if (Math.hypot(ME.x - p.x, ME.z - p.z) < 2.8) near = { k: 'talk', p, t: 'Talk' };
  if (!near && Math.hypot(ME.x - P.x, ME.z - P.z) < 6.5) near = { k: 'plane', t: guest() ? 'Climb on the wing' : 'Climb in' };
  $('prompt').textContent = near ? (pad ? `${pad.x}: ${near.t}` : touch ? near.t : `E: ${near.t}`) : '';
  shoot(dt, f, eye, dir, s, c);
  // night raids
  if (!guest() && f.kind !== 'city' && f.kind !== 'town' && !deep(ME.x) && night() > .6 && Math.abs(ME.z - f.z) < 300) { raidT -= dt; if (raidT < 0) { raidT = R(20, 30) - S.at; if (f.foes.filter(e => !e.dead && !deep(e.x)).length < 9) { const a = R(6.28); for (let k = 0; k < 2 + (S.at > 2) + dif().raid; k++) { foe(f, ME.x + Math.cos(a) * 62 + k * 3, ME.z + Math.sin(a) * 62, false); f.foes[f.foes.length - 1].st = 'fight'; } alertMsg('Night raid!', true); once('raid', 'They come out after dark. Watch your back!'); } } }
}
function shoot(dt, f, eye, dir, s, c) {
  ME.cd -= dt; ME.hit = (ME.hit || 0) - dt; if (ME.hit < 0) $('cross').className = ''; const gun = arm(), id = holding(), go = K.Fire || K.KeyF;
  if (ME.used && go) return; ME.used = 0; // let go of the button before doing the next thing
  if (id && !GUNS[id]) { if (go) { ME.used = 1; use(S.sel); } return; }
  if ((touch || pad) && K.Fire && !gun.melee) { let best = .985, to = null; const see = (q, wall) => { const d = q.clone().sub(eye), l = d.length(); d.divideScalar(l); const c = d.dot(dir); if (c > best && l < 420 && (!wall || ray(eye, d, l, f) >= l - .6)) { best = c; to = d; } };
    for (const e of f.foes) if (!e.dead) see(V(e.x, ground(e.x, e.z) + 1.3 * (e.big ? 1.35 : 1), e.z), 1); for (const j of jets) see(j.m.position, 0); if (to) dir = to; }
  if ((K.Fire || K.KeyF) && ME.cd < 0) {
    const dry = !gun.melee && S.ammo < 1; ME.cd = gun.cd * (is('gun') ? .75 : 1); ME.kick = 1;
    if (dry) { beep(200, 150, .05); alertMsg('No ammo. Hold something else', true, 1.4); }
    else {
      if (gun.melee) hiss(900, .12, .3, 300); else { S.ammo--; ME.shots = (ME.shots || 0) + 1; bang(gun.n2 ? .7 : 1); f.foes.forEach(e => { if (Math.hypot(e.x - ME.x, e.z - ME.z) < 60) e.st = 'fight'; }); }
      for (let i = 0; i < (gun.n2 || 1); i++) {
        const d = dir.clone().add(V(R(-1, 1), R(-1, 1), R(-1, 1)).multiplyScalar(gun.spread || 0)).normalize(), max = gun.melee ? 3.2 : 160; let lim = ray(eye, d, max, f), who = null, head = 0;
        for (const e of f.foes) if (!e.dead) for (const [h, r] of [[1.95, .42], [1.2, .68], [.5, .5]]) { const k = e.big ? 1.35 : 1, q = V(e.x, ground(e.x, e.z) + h * k, e.z).sub(eye), t = q.dot(d); if (t > 0 && t < lim && q.addScaledVector(d, -t).length() < r * k * (gun.melee ? 1.7 : 1)) { lim = t; who = e; head = h > 1.9; } }
        let jet = null; if (!gun.melee) for (const j of jets) { const q = j.m.position.clone().sub(eye), t = q.dot(d); if (t > 0 && t < 420 && (lim >= max || t < lim) && q.addScaledVector(d, -t).length() < 6.5) { lim = t; jet = j; who = null; } }
        if (!gun.melee) tracer(eye.clone().add(V(c * .3, -.22, -s * .3)).addScaledVector(dir, 1), eye.clone().addScaledVector(d, lim), 0xffe6a0, .03);
        if (jet) { const q = jet.m.position, dm = gun.dmg * .6 * (is('gun') ? 1.35 : 1); $('cross').className = 'hit'; ME.hit = .12; beep(800, 500, .06, .15); puff(q.x, q.y, q.z, 0, 0, 0, 1, 4, .4, 0xffc04d); if (guest()) ask('jh', jet.id, r1(dm)); else jet.hp -= dm; }
        else if (who) { const dm = gun.dmg * (head ? 2 : 1) * (is('gun') ? 1.35 : 1); if (guest()) ask('sh', who.id, dm); else who.hp -= dm; who.st = 'fight'; $('cross').className = 'hit'; ME.hit = .12; beep(head ? 1200 : 800, 500, .06, .15); if (who.hp <= 0 && !guest()) kill(f, who); }
        else if (lim < max) { const q = eye.clone().addScaledVector(d, lim - .1); puff(q.x, q.y, q.z, R(-1, 1), 1, R(-1, 1), .15, .6, .3, 0xd9c48e); }
      }
    }
  }
}
function kill(f, e) { e.dead = .01; S.kills++; if (e.boss) { both('boss'); tell('You beat the dungeon boss!'); drop(f, 'medal', e.x - 1, .1, e.z); } const y = ground(e.x, e.z) + .1; drop(f, R() < .55 ? 'ammo' : 'cash', e.x, y, e.z); if (e.big) drop(f, 'gold', e.x + 1, y, e.z); }
function foes(dt, f) {
  const tg = []; if (mode === 'fly') tg.push({ x: P.x, y: P.y, z: P.z, fly: 1 }); if (mode === 'foot') tg.push({ x: ME.x, y: ME.y, z: ME.z, run: ME.run });
  for (const p of others()) { const s = p.presence.me; if (s.m === 'foot') tg.push({ x: num(s.x), y: num(s.y), z: num(s.z), run: s.u, peer: p.peer }); }
  for (const e of [...f.foes]) {
    const gy = ground(e.x, e.z);
    if (e.dead) { e.dead += dt; e.m.rotation.x = Math.min(1.5, e.dead * 5); e.m.position.y = gy + .2 - Math.max(0, e.dead - 3) * .5; if (e.dead > 5) { scene.remove(e.m); f.foes.splice(f.foes.indexOf(e), 1); } continue; }
    let b = null, d = 260; for (const t of tg) { const l = Math.hypot(t.x - e.x, t.z - e.z); if (l < d) { d = l; b = t; } } if (!b) { e.m.position.set(e.x, gy, e.z); continue; }
    const { x: tx, y: ty, z: tz, fly } = b, dx = tx - e.x, dz = tz - e.z; if ( (fly && !P.ground && P.y > 60)) { e.m.position.set(e.x, gy, e.z); continue; }
    const eye = V(e.x, gy + 1.8, e.z), to = V(dx, ty + 1.3 - eye.y, dz), L = to.length(); to.divideScalar(L); const sees = d < 85 && ray(eye, to, L, f) >= L - .3;
    if (e.st === 'walk' && sees && d < (night() > .5 ? 30 : 42)) { e.st = 'fight'; e.cd = R(.7, 1.4); f.foes.forEach(o => { if (Math.hypot(o.x - e.x, o.z - e.z) < 28) o.st = 'fight'; }); }
    let mx = 0, mz = 0, sp = 2; e.t -= dt;
    if (e.st === 'walk') { if (e.t < 0) { e.t = R(3, 7); e.tx = e.x + R(-14, 14); e.tz = e.z + R(-14, 14); } const ex = e.tx - e.x, ez = e.tz - e.z, l = Math.hypot(ex, ez); if (l > 1) { mx = ex / l; mz = ez / l; e.yaw = Math.atan2(-mx, -mz); } }
    else {
      e.yaw = Math.atan2(-dx, -dz); if (e.t < 0) { e.t = R(1.2, 2.6); e.side *= -1; }
      if (!sees || d > 20) { mx = dx / d; mz = dz / d; sp = e.big ? 3.4 : 5; if (e.stuck > .3) { mx = -dz / d * e.side; mz = dx / d * e.side; } } else { mx = -dz / d * e.side; mz = dx / d * e.side; sp = 1.8; }
      e.cd -= dt; if (sees && e.cd < 0 && d < 65) { e.cd = e.big ? .55 : R(1.1, 2); bang(.5); const hit = R() < clamp(1 - d / 62, .08, .72) * (b.run ? .5 : .85) * dif().aim, end = V(tx, ty + 1.2, tz); if (!hit) end.add(V(R(-2, 2), R(-.5, 1.5), R(-2, 2))); tracer(eye.clone().addScaledVector(to, 1.6), end, 0xff9a5a, .04); cast('fire', e.id, r1(end.x), r1(end.y), r1(end.z)); if (hit) b.peer ? cast('hit', b.peer, e.big ? 9 : 7) : fly ? hitPlane(2, 'Raiders shot up the plane.') : hitMe(e.big ? 9 : 7, 'Raiders got you.'); }
    }
    const ox = e.x, oz = e.z; e.x += mx * sp * dt; e.z += mz * sp * dt; slide(e, .55, 1.8, f); const moved = Math.hypot(e.x - ox, e.z - oz); e.stuck = moved < sp * dt * .4 && (mx || mz) ? Math.min(1.2, (e.stuck || 0) + dt) : Math.max(0, (e.stuck || 0) - dt * .5);
    e.w = (e.w || 0) + moved * 2.4; e.m.legs[0].rotation.x = Math.sin(e.w) * .6 * (moved > .001); e.m.legs[1].rotation.x = -e.m.legs[0].rotation.x; e.m.position.set(e.x, gy, e.z); e.m.rotation.set(0, e.yaw, 0);
  }
}

function riding(dt) {
  const q = seatPos(seatOf(net.me)), y = P.yaw + ME.yaw; ME.x = q.x; ME.y = q.y; ME.z = q.z; ME.run = 0; ME.yaw += ax('ArrowLeft', 'ArrowRight') * 2.3 * sens() * dt; ME.pitch = clamp(ME.pitch + (ax('ArrowUp', 'ArrowDown') + 0) * 1.4 * dt, -1.4, 1.4); if (touch && !pad) { ME.yaw -= T.x * 2 * dt; ME.pitch = clamp(ME.pitch + T.y * 1.4 * dt, -1.4, 1.4); }
  const s = Math.sin(y), c = Math.cos(y); shoot(dt, field(), V(ME.x, ME.y + 1.4, ME.z), V(-s * Math.cos(ME.pitch), Math.sin(ME.pitch), -c * Math.cos(ME.pitch)), s, c);
}
/* ---------- co-op ----------
   One shared plane, up to four players. The host runs the world and flies; everyone else sends
   where they are plus a queue of requests, and draws what the host reports.
   All of it travels as room presence, so anyone who can open the page can play. */
const MAXCREW = 4, COL = [0x3f6f8c, 0xd8392b, 0x5f8c3c, 0x8a4f9c], SEATS = [V(-2.7, -.32, -.9), V(2.7, -.32, -.9), V(0, 2.2, -1.3)];
const r1 = n => Math.round(n * 10) / 10, r2 = n => Math.round(n * 100) / 100, num = (v, d = 0) => Number.isFinite(v) ? v : d;
const clean = s => String(s || '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 14) || 'Pilot';
const invited = (/[?&]crew=([a-z0-9]{5})\b/i.exec(location.search) || [])[1];
let joining = false, lobby = null, seq = 1, evSeq = 1, avatars = {}, room0 = 'wait';
const guest = () => !!net && net.role === 'guest', hosting = () => !!net && net.role === 'host', frozen = () => paused && !net;
const others = () => net ? net.room.peers().filter(p => !p.sameTab && p.kind !== 'agent' && p.presence.me) : [];
const ask = (...a) => { if (guest()) { net.q.push([seq++, ...a]); if (net.q.length > 40) net.q.shift(); } };
const cast = (...a) => { if (hosting()) { net.ev.push([evSeq++, ...a]); net.evT.push(performance.now()); } };
const seatOf = peer => { const ids = [...others().map(p => p.peer), net.me].filter(p => p !== (guest() ? net.host : net.me)).sort(); return SEATS[Math.max(0, ids.indexOf(peer)) % 3]; };
const seatPos = s => s.clone().applyEuler(plane.rotation).add(plane.position);

(async () => {
  await 0; // let the rest of this file set up first
  try { lobby = window.claude && window.claude.use ? await window.claude.use('room') : window.directRoom || null; } catch (e) { lobby = null; }
  room0 = lobby ? 'ok' : 'none'; if (direct() && invited) { $('code').value = invited.toUpperCase(); $('crew').hidden = false; if (!touch) $('nick').focus(); } if (lobby) lobby.onPeers(drawCrews, () => { lobby = null; room0 = 'none'; drawCrews(); }); drawCrews();
})();
const direct = () => !!(lobby && lobby.direct), inviteLink = () => location.origin + location.pathname + '?crew=' + net.code;
function drawCrews() {
  $('codebox').hidden = !direct(); if (direct()) $('howjoin').textContent = 'Start a crew and send your friends the invite link or the crew code. They open it, type a name and join. No account needed.';
  if ($('crew').hidden || joining) return; const list = lobby ? lobby.peers().filter(p => !p.sameTab && p.presence.crew && typeof p.presence.crew.code === 'string') : [];
  $('crewnote').textContent = room0 === 'wait' ? 'Connecting…' : direct() ? (invited ? 'You have been invited! Type your name and press Join.' : 'Start a crew and send your friends the code, or type a code to join theirs.') : room0 === 'none' ? 'Co-op is not available in this view. Everyone needs to be signed in to Claude and invited to this page by its owner. A public link only allows solo play.' : list.length ? 'Pick a crew to join, or start your own.' : 'No crews are open right now. Start one, then have your friends open this same page and press "Play with friends".';
  $('newcrew').disabled = room0 !== 'ok';
  $('crews').innerHTML = ''; for (const p of list) { const c = p.presence.crew, b = document.createElement('button'), n = num(c.n, 1); b.textContent = `Join ${clean(c.name)}'s crew (${n} of ${MAXCREW})`; b.disabled = n >= MAXCREW; b.onclick = () => joinCrew(c.code); $('crews').append(b); }
}
try { $('nick').value = localStorage.getItem('rustbird-name') || ''; } catch (e) {}
const nick = () => { const n = clean($('nick').value); try { localStorage.setItem('rustbird-name', n); } catch (e) {} return n; };
$('friends').onclick = () => { drawJobs(); $('crew').hidden = false; drawCrews(); if (!touch) $('nick').focus(); };
$('crewx').onclick = () => { $('crew').hidden = true; };
$('newcrew').onclick = () => startCrew();
async function enter(code, role) {
  if (joining || !lobby) return null; joining = true; audio(); $('crewnote').textContent = 'Connecting…'; const name = nick();
  try {
    const room = await lobby.join(code, role), mine = (room.peers().find(p => p.sameTab) || lobby.peers().find(p => p.sameTab) || {}).peer;
    net = { role, room, code, name, me: mine, talk: {}, mine: [], q: [], ev: [], evT: [], ak: {}, bank0: bank, t: 0, seen: 0, stale: 0, gone: 0, run: (Date.now() % 1e8), lastRun: 0, dead: '' };
    room.onPeers(() => {}, () => { if (net && net.room === room) lost(); });
    return net;
  } catch (e) { $('crewnote').textContent = direct() && e.message ? e.message : 'Could not connect. Try again in a moment.'; return null; } finally { joining = false; }
}
async function startCrew() {
  const AZ = 'abcdefghjkmnpqrstuvwxyz23456789', code = direct() ? Array.from(crypto.getRandomValues(new Uint8Array(5)), b => AZ[b % AZ.length]).join('') : 'crew-' + Math.random().toString(36).slice(2, 9); if (!await enter(code, 'host')) return;
  $('crew').hidden = true; begin(null, direct());
  if (direct()) invite(); else alertMsg('Crew open! Friends can join from this page', false, 5); lobby.presence({ crew: { code, name: net.name, n: 1 } }).catch(() => {});
}
function invite() {
  dialog('Crew code: ' + net.code.toUpperCase(), 'Send your friends this link. They just open it, type a name and join. You can find it again by pausing.', [[touch && navigator.share ? 'Send invite link' : 'Copy invite link', e => touch && navigator.share ? navigator.share({ title: "Rustbird '63", url: inviteLink() }).catch(() => {}) : copyLink(e.target)], ['Play', resume, 1], ['Leave the crew', menu, 1]]);
  const i = document.createElement('input'); i.readOnly = true; i.value = inviteLink(); i.id = 'invlink'; i.setAttribute('aria-label', 'Invite link'); i.onfocus = () => i.select(); $('op').append(i);
}
function copyLink(b) { const done = () => { b.textContent = 'Copied'; }, hand = () => { const i = $('invlink'); if (i) i.focus(); b.textContent = 'Select the link and copy it'; }; try { navigator.clipboard.writeText(inviteLink()).then(done, hand); } catch (e) { hand(); } }
$('joincode').onclick = () => { const c = $('code').value.trim().toLowerCase(); if (/^[a-z0-9]{5}$/.test(c)) joinCrew(c); else $('crewnote').textContent = 'A crew code has 5 letters and numbers.'; };
$('code').onkeydown = e => { if (e.key === 'Enter') $('joincode').click(); };
async function joinCrew(code) {
  if (!await enter(code, 'guest')) return; const n = net; $('crewnote').textContent = 'Climbing aboard…'; n.room.presence({ n: n.name, me: { m: 'join' } }).catch(() => {});
  for (let i = 0; i < 80 && net === n; i++) {
    const h = n.room.peers().find(p => !p.sameTab && p.presence.h && p.presence.w);
    if (h) { n.host = h.peer; n.me = n.me || (n.room.peers().find(p => p.sameTab) || {}).peer; n.seen = (h.presence.ev || []).reduce((a, e) => Math.max(a, num(e[0])), 0); if (n.room.peers().filter(p => p.kind !== 'agent').length > MAXCREW) { leaveCrew(); $('crewnote').textContent = 'That crew is full.'; return; } $('crew').hidden = true; mode = 'foot'; netTick(0); return; }
    await new Promise(r => setTimeout(r, 100));
  }
  if (net === n) { const why = n.room.why; leaveCrew(); $('crewnote').textContent = why || 'That crew is not answering. They may have left.'; }
}
/* ---------- crew chat: guests send to the host, the host passes it on ---------- */
const words = s => String(s || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const QUICK = ['Wait for me!', 'I need help!', 'Found fuel!', "Let's fly!", 'Enemies here!', 'Thanks!'];
let chatOff = false; try { chatOff = localStorage.getItem('rustbird-chat') === 'off'; } catch (e) {}
function chatLine(n, t, c) {
  if (!t || (chatOff && n)) return; const p = document.createElement('p'); if (n) { const b = document.createElement('b'); b.textContent = n + ': '; b.className = 'c' + (c || 0); p.append(b); } p.append(t); $('chatlog').append(p);
  while ($('chatlog').children.length > 6) $('chatlog').firstChild.remove(); setTimeout(() => p.classList.add('old'), 12000); if (n && n !== 'You') beep(660, 880, .07, .1);
}
function drawChat() { $('chatlog').hidden = chatOff; $('chathide').textContent = chatOff ? 'Show chat' : 'Hide chat'; $('chathide').setAttribute('aria-pressed', chatOff); }
function openChat() { if (!net || !playing() || paused || chatting) return; idle(); chatting = true; unlock(); drawChat(); $('chat').hidden = false; $('chatlog').classList.add('all'); $('chatin').value = ''; if (!pad) $('chatin').focus(); else $('quick').firstChild.focus(); }
function shutChat() { if (!chatting) return; chatting = false; $('chat').hidden = true; $('chatlog').classList.remove('all'); if (document.activeElement) document.activeElement.blur(); if (touch) scrollTo(0, 0); lock(); }
function sendChat(s) {
  const t = words(s), now = performance.now(); if (!net || !t) return shutChat(); net.mine = net.mine.filter(v => now - v < 8000); if (net.mine.length >= 5) { $('chatin').value = ''; chatLine('', 'Slow down a little'); return; } net.mine.push(now);
  if (chatOff) { chatOff = false; saveChat(); } chatLine('You', t, 3); if (guest()) ask('chat', t); else cast('chat', net.me, net.name, t); shutChat();
}
const saveChat = () => { try { localStorage.setItem('rustbird-chat', chatOff ? 'off' : 'on'); } catch (e) {} drawChat(); };
$('quick').innerHTML = QUICK.map(t => `<button type="button">${t}</button>`).join(''); $('quick').onclick = e => { const b = e.target.closest('button'); if (b) sendChat(b.textContent); };
$('chatform').onsubmit = e => { e.preventDefault(); sendChat($('chatin').value); }; $('chatx').onclick = shutChat; $('chathide').onclick = () => { chatOff = !chatOff; if (chatOff) $('chatlog').innerHTML = ''; saveChat(); }; $('chatb').onclick = () => { $('chatb').blur(); chatting ? shutChat() : openChat(); };
function leaveCrew() {
  shutChat(); $('chatlog').innerHTML = ''; $('chatb').hidden = true;
  const n = net; if (guest()) bankNow(); net = null; for (const k in avatars) dropAvatar(k); $('mates').textContent = ''; if (!n) return;
  if (lobby && n.role === 'host') lobby.presence({ crew: null }).catch(() => {}); n.room.leave().catch(() => {});
}
function lost() {
  if (guest() && !net.w) { const why = net.room.why; leaveCrew(); $('crewnote').textContent = why || 'Could not join that crew.'; return; }
  if (guest()) { const at = { ...S, bag: [...S.bag], own: { ...S.own }, dens: { ...S.dens }, up: { ...S.up } }; leaveCrew(); at.money = S.money = bank; plane.visible = true; mode = 'dead'; dialog('The crew is gone', 'The host left or the connection dropped. You still have everything you were carrying.', [['Keep going alone', () => begin(at)], ['Title screen', menu, 1]]); }
  else { leaveCrew(); if (playing()) alertMsg('Connection lost. You are flying solo', true, 4); }
}

/* what everyone sends, about 15 times a second */
function flush() {
  const looks = mode === 'ride' ? P.yaw + ME.yaw : ME.yaw;
  const out = { n: net.name, me: { r: net.run, m: mode, j: S.job, x: r2(ME.x), y: r2(ME.y), z: r2(ME.z), w: r2(looks), p: r2(ME.pitch), h: Math.round(S.hp), f: ME.shots || 0, u: ME.run ? 1 : 0, t: worn, i: holding() || '' } };
  if (guest()) out.q = net.q;
  else {
    const f = field(P.z), now = performance.now(); while (net.evT.length && (now - net.evT[0] > 2200 || net.ev.length > 34)) { net.evT.shift(); net.ev.shift(); }
    const have = new Set(f.loot.filter(o => !o.dyn).map(o => o.id));
    out.h = 1; out.ev = net.ev; out.ak = net.ak;
    out.w = {
      r: net.run, s: worldSeed, m: mode, y: net.dead, b: plane.visible ? 0 : 1,
      S: [S.at, r1(S.fuel), r1(S.eng), r1(S.hull), Math.round(S.time * 1e4) / 1e4, Math.round(S.front), S.money, S.kills, Math.round(S.secs), UPS.reduce((a, k, i) => a + (S.up[k] ? 1 << i : 0), 0), LV.indexOf(S.lvl)],
      P: [r2(P.x), r2(P.y), r2(P.z), r2(P.yaw), r2(P.pitch), r2(P.roll), r1(P.v), r2(P.thr), P.on ? 1 : 0, Math.round(P.heat), P.ground ? 1 : 0, P.taps],
      f: f.i, e: f.foes.slice(0, 26).map(e => [e.id, r1(e.x), r1(e.z), r1(e.yaw), Math.round(e.dead ? 0 : e.hp), e.big ? 1 : 0]),
      l: Array.from({ length: f.fixed }, (_, i) => have.has(i) ? 1 : 0).join(''), d: f.loot.filter(o => o.dyn).slice(-22).map(o => [o.id, o.type, r1(o.x), r1(o.y), r1(o.z), o.amt]),
      j: jets.map(j => [j.id, r1(j.m.position.x), r1(j.m.position.y), r1(j.m.position.z), r2(j.d.x), r2(j.d.y), r2(j.d.z), Math.round(j.hp), j.off > 0 ? j.side : 0])
    };
  }
  net.room.presence(out).catch(() => {});
}
function netTick(dt) {
  if ($('chatb').hidden) $('chatb').hidden = false; if (chatting && (paused || !playing())) shutChat();
  if (!net.hinted && playing() && others().length) { net.hinted = 1; chatLine('', pad ? `Press ${pad.v} to chat` : touch ? 'Tap the speech bubble to chat' : 'Press T to chat'); }
  const ps = others();
  if (hosting()) { for (const p of ps) serve(p); const n = ps.length + 1; if (n !== net.n) { net.n = n; if (lobby) lobby.presence({ crew: { code: net.code, name: net.name, n } }).catch(() => {}); }
    if (mode === 'down' && ps.every(p => p.presence.me.m === 'down' || p.presence.me.m === 'join')) die('Everyone went down.'); }
  else {
    const h = ps.find(p => p.peer === net.host); if (!h || !h.presence.w) { net.gone += dt; if (net.gone > 4) return lost(); } else { net.gone = 0; try { follow(h.presence, dt); } catch (e) { console.warn('bad update', e); } }
  }
  if (!net) return;
  if (mode === 'down') { ME.down -= dt; $('alert').className = 'bad'; $('alert').textContent = `You're down. Back up in ${Math.ceil(ME.down)}`; alertT = .3; if (ME.down <= 0) { S.hp = 60; ME.x = P.x + Math.cos(P.yaw) * 4; ME.z = P.z - Math.sin(P.yaw) * 4; ME.y = ground(ME.x, ME.z); ME.vy = 0; setMode('foot'); alertMsg('Back on your feet'); } }
  crewDraw(ps, dt);
  net.t -= dt; if (net.t <= 0) { net.t = .066; flush(); }
}
/* host: carry out what a crew member asked for */
function serve(p) {
  const q = p.presence.q; if (!Array.isArray(q)) return; let last = net.ak[p.peer] || 0;
  for (const a of q) {
    if (!Array.isArray(a) || !(a[0] > last)) continue; last = a[0]; const [, k, x, y, z] = a;
    if (k === 'sh') for (const f of SITES) { const e = f.foes.find(e => e.id === x); if (e && !e.dead) { e.hp -= clamp(num(y), 0, 200); e.st = 'fight'; if (e.hp <= 0) kill(f, e); } }
    if (k === 'jh') { const j = jets.find(j => j.id === x); if (j) j.hp -= clamp(num(y), 0, 100); }
    if (k === 'take' && SITES[x]) { const f = SITES[x], o = f.loot.find(o => o.id === y); if (o) { unloot(f, o); if (thing(o.type).pay) S.money += o.amt; cast('got', p.peer, o.type, o.amt); } }
    if (k === 'nade') burst(clamp(num(x), -900, 2100), clamp(num(y), -20, 300), num(z));
    if (k === 'drop' && thing(x) && !thing(x).auto && !thing(x).pay) drop(field(num(z)), x, clamp(num(y), -800, 2100), ground(num(y), num(z)) + .1, num(z));
    if (k === 'fix' && ['fuel', 'parts', 'patch', 'rocket', 'goldkit'].includes(x)) { mend(x, p.presence.me.j); alertMsg(`${clean(p.presence.n)} used ${ITEMS[x].n.toLowerCase()}`); }
    if (k === 'crank' && mode === 'fly') crank(p.presence.me.j === 'mech' ? 2 : 1);
    if (k === 'aid' && p.presence.me.j === 'med') { const v = clamp(num(y), 0, 80); if (x === net.me) aided(v); else cast('aid', x, v); }
    if (k === 'chat') { const t = words(x), now = performance.now(), l = (net.talk[p.peer] = (net.talk[p.peer] || []).filter(v => now - v < 8000)); if (t && l.length < 6) { l.push(now); cast('chat', p.peer, clean(p.presence.n), t); chatLine(clean(p.presence.n), t, 1 + Math.max(0, others().indexOf(p))); } }
    if (k === 'pay') S.money += clamp(Math.round(num(x)), 0, 1200);
    if (k === 'buy' && WARES[x]) { const id = WARES[x][0], c = price(WARES[x][1], siteAt(num(p.presence.me.z))); if (S.money >= c && !S.up[id]) { S.money -= c; if (UPS.includes(id)) S.up[id] = 1; cast('buy', p.peer, x); } }
  }
  net.ak[p.peer] = last;
}
/* guest: mirror the host's world */
function follow(h, dt) {
  const w = h.w, s = w.S, fresh1 = w !== net.w; net.w = w;
  if (w.r !== net.run) { net.run = w.r; board(w); }
  const ack = num((h.ak || {})[net.me]); if (net.q.length && net.q[0][0] <= ack) net.q = net.q.filter(a => a[0] > ack);
  if (fresh1) {
    net.stale = 0; net.age = 0; const old = S.at, cash = S.money;
    [S.at, S.fuel, S.eng, S.hull, S.time, S.front, S.money, S.kills, S.secs] = s.slice(0, 9).map(v => num(v)); if (net.base === undefined) net.base = S.money; S.at = clamp(Math.round(S.at), 0, LAST); S.up = Object.fromEntries(UPS.map((k, i) => [k, s[9] >> i & 1])); if (S.at > old) did('land');
    if (S.at > old && S.at < LAST) { alertMsg(`Landed at ${FIELDS[S.at].name}`); }
    if (cash !== S.money && !$('shop').hidden) drawShop();
    [, , , , , , P.v, P.thr, P.on, P.heat, P.ground, P.taps] = w.P.map(v => num(v)); mirror(w);
  } else if ((net.stale += dt) > 3 && playing()) { $('alert').className = 'bad'; $('alert').textContent = `Waiting for ${clean(h.n)}`; alertT = .3; }
  net.age = Math.min(.4, net.age + dt); const t = w.P, k = 1 - Math.exp(-dt * 11), c = Math.cos(t[4]), far = Math.hypot(t[0] - P.x, t[2] - P.z) > 70, L = (a, b) => far ? b : lerp(a, b, k);
  P.x = L(P.x, t[0] - Math.sin(t[3]) * c * t[6] * net.age); P.y = L(P.y, t[1] + Math.sin(t[4]) * t[6] * net.age); P.z = L(P.z, t[2] - Math.cos(t[3]) * c * t[6] * net.age); P.yaw = L(P.yaw, t[3]); P.pitch = L(P.pitch, t[4]); P.roll = L(P.roll, t[5]);
  plane.position.set(P.x, P.y, P.z); plane.rotation.set(P.pitch, P.yaw, P.roll);
  for (const e of h.ev || []) if (e[0] > net.seen) { net.seen = e[0]; hear(e); }
  if (w.m !== net.hm) {
    net.hm = w.m;
    if (w.m === 'dead') { mode = 'dead'; if (w.b) { boom(P.x, P.y, P.z, 1.6); blast(); plane.visible = false; } dialog("Your crew didn't make it", `${String(w.y || '').slice(0, 90)} Waiting for ${clean(h.n)} to try again.`, [['Leave the crew', menu, 1]]); }
    if (w.m === 'won') { mode = 'won'; made(); dialog('You reached Haven City', `You and ${clean(h.n)} got Grandpa's plane all the way there, and beat ${S.kills} enemies on the way.`, [['Leave the crew', menu, 1]]); }
  }
  if ((mode === 'foot' || mode === 'down') && w.m === 'fly' && !P.ground && Math.hypot(P.x - ME.x, P.z - ME.z) > 120) { S.hp = Math.max(S.hp, 40); ride(); alertMsg('You grabbed on just in time!'); }
}
function board(w) { // a new run, or joining one
  useMap(Math.max(0, SEEDS.indexOf(w.s))); nextMap = (map + 1 + Math.floor(Math.random() * 9)) % 10; const at = clamp(num(w.S[0]), 0, LAST); S = { ...fresh(), at, money: 0, job, lvl: LV[num(w.S[10], 1)] || 'norm' }; kit();
  SITES.forEach(q => q.i !== LAST && build(q)); clearAir(); net.hm = ''; hurt = shake = 0; tips = { can: 0 }; seenK = -1;
  [P.x, P.y, P.z, P.yaw, P.pitch, P.roll] = w.P.map(v => num(v)); plane.visible = true;
  const side = net.me > net.host ? 5 : 8; Object.assign(ME, { x: P.x + side + 5, z: P.z + 7 + side / 2, yaw: .85, pitch: -.03, vy: 0, shots: 0 }); ME.y = ground(ME.x, ME.z);
  warm(); openGame(); setMode('foot'); drawBag(); drawGun(); fit(); lock(); if (w.m === 'fly' && !w.P[10]) ride(); say('Hop on a wing and hold tight, kid. Shoot anything that shoots at us!', 7);
}
function ride() { setMode('ride'); ME.yaw = 0; ME.pitch = 0; once('ride', 'Aim with the mouse and shoot those fighters. R helps with the engine!'); }
function mirror(w) {
  const f = SITES[w.f]; if (!f) return;
  for (const o of [...f.loot]) if (!o.dyn ? w.l[o.id] === '0' : !w.d.some(d => d[0] === o.id)) unloot(f, o);
  for (const d of w.d) if (thing(d[1]) && !f.loot.some(o => o.id === d[0])) { drop(f, d[1], num(d[2]), num(d[3]), num(d[4])); const o = f.loot[f.loot.length - 1]; o.id = d[0]; o.amt = num(d[5], 1); }
  for (const q of SITES) for (const e of [...q.foes]) if (q !== f || !w.e.some(a => a[0] === e.id)) { scene.remove(e.m); q.foes.splice(q.foes.indexOf(e), 1); }
  for (const a of w.e) { let e = f.foes.find(e => e.id === a[0]); if (!e) { foe(f, num(a[1]), num(a[2]), !!a[5]); e = f.foes[f.foes.length - 1]; e.id = a[0]; } e.tx = num(a[1]); e.tz = num(a[2]); e.ty = num(a[3]); e.hp = num(a[4]); if (e.hp <= 0 && !e.dead) e.dead = .01; }
  for (const j of [...jets]) if (!w.j.some(a => a[0] === j.id)) { if (j.hp < 45) { const p = j.m.position; boom(p.x, p.y, p.z, 1.6); blast(); } scene.remove(j.m); jets.splice(jets.indexOf(j), 1); }
  for (const a of w.j) { let j = jets.find(j => j.id === a[0]); if (!j) { j = { id: a[0], m: jetMesh(), d: V(0, 0, 1), to: V(0, 0, 0) }; j.m.position.set(num(a[1]), num(a[2]), num(a[3])); jets.push(j); } j.to.set(num(a[1]), num(a[2]), num(a[3])); j.d.set(num(a[4]), num(a[5]), num(a[6], 1)); j.hp = num(a[7]); j.bank = num(a[8]); }
}
function mirrorMove(dt) {
  const k = 1 - Math.exp(-dt * 10);
  for (const e of field().foes) {
    const ox = e.x, oz = e.z; if (!e.dead) { e.x = lerp(e.x, e.tx, k); e.z = lerp(e.z, e.tz, k); } const y = ground(e.x, e.z), mv = Math.hypot(e.x - ox, e.z - oz);
    e.w = (e.w || 0) + mv * 2.4; e.m.legs[0].rotation.x = mv > .004 ? Math.sin(e.w) * .6 : 0; e.m.legs[1].rotation.x = -e.m.legs[0].rotation.x;
    if (e.dead) e.dead += dt; e.m.position.set(e.x, y + (e.dead ? .2 - Math.max(0, e.dead - 3) * .5 : 0), e.z); e.m.rotation.set(e.dead ? Math.min(1.5, e.dead * 5) : 0, e.dead ? e.m.rotation.y : e.ty, 0);
  }
  for (const j of jets) { j.to.addScaledVector(j.d, 60 * dt); j.m.position.lerp(j.to, k); j.m.lookAt(j.m.position.clone().sub(j.d)); j.m.rotateZ(j.bank * .7); if (j.hp < 40 && R() < .5) puff(j.m.position.x, j.m.position.y, j.m.position.z, 0, 1, 0, 1.4, 3, 1, 0x3a3230); }
}
function hear([, k, a, b, c, d, e, f]) {
  if (k === 'hit' && a === net.me) hitMe(clamp(num(b), 0, 40), 'Raiders got you.');
  if (k === 'got' && a === net.me && thing(b)) { if (thing(b).pay) { beep(900, 1300, .12); if (b === 'chest') did('chest'); alertMsg(`+$${num(c)} for the crew`, false, 1); } else if (give(b, num(c, 1))) gotTip(b); else ask('drop', b, r1(ME.x), r1(ME.z)); }
  if (k === 'did' && (a === 'jet' || a === 'boss')) did(a);
  if (k === 'nade') pop(num(a), num(b), num(c));
  if (k === 'chat' && a !== net.me) chatLine(clean(b), words(c), a === net.host ? 0 : 1);
  if (k === 'aid' && a === net.me) aided(clamp(num(b), 0, 80));
  if (k === 'buy' && a === net.me && WARES[b]) { ware(WARES[b][0]); drawShop(); }
  if (k === 'msg') alertMsg(String(a).slice(0, 80), !!b, 3);
  if (k === 'say') say(String(a).slice(0, 160));
  if (k === 'fire') { const q = field().foes.find(q => q.id === a); if (q) { tracer(V(q.x, ground(q.x, q.z) + 1.6, q.z), V(num(b), num(c), num(d)), 0xff9a5a, .04); bang(.5); } }
  if (k === 'gun') { tracer(seatPos(V(0, 1.8, 1.7)), V(num(a), num(b), num(c)), 0xffd97a, .16); bang(.8); }
  if (k === 'flak') flakAt(V(num(a), num(b), num(c)));
  if (k === 'shot') shotAt(V(num(a), num(b), num(c)), V(num(d), num(e), num(f)));
}
/* the other players */
function tag(t, title) {
  const c = document.createElement('canvas'), h = title ? 92 : 56; c.width = 256; c.height = h; const g = c.getContext('2d'); g.textAlign = 'center'; g.strokeStyle = '#1d1512';
  const put = (s, y, px, col) => { do g.font = `700 ${px}px Barlow,Arial`; while (g.measureText(s).width > 244 && --px > 12); g.lineWidth = px / 5; g.strokeText(s, 128, y); g.fillStyle = col; g.fillText(s, 128, y); };
  if (title) put(title, 30, 27, '#f5c543'); put(t, h - 16, 34, '#fff1d6');
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, fog: false })); s.scale.set(2.8, 2.8 * h / 256, 1); s.position.y = 2.55 + s.scale.y / 2; return s;
}
function outfit(a, s) { // a friend's title and what is in their hands
  const t = titleOf(s.t), i = thing(s.i) ? s.i : '';
  if (!a.tag || a.title !== t) { if (a.tag) { a.m.remove(a.tag); a.tag.material.map.dispose(); a.tag.material.dispose(); } a.title = t; a.tag = tag(a.n, t); a.m.add(a.tag); }
  if (a.i !== i) { a.i = i; if (a.held) a.m.remove(a.held); a.held = null; const gun = GUNS[i] && !GUNS[i].melee; a.m.rifle.visible = !!gun; if (i && !gun) { a.held = relic(new THREE.Group(), i); a.held.scale.setScalar(.75); a.held.position.set(.12, 1.22, -.62); a.m.add(a.held); } }
}
function dropAvatar(k) { const a = avatars[k]; scene.remove(a.m); a.tag.material.map.dispose(); a.tag.material.dispose(); delete avatars[k]; }
function crewDraw(ps, dt) {
  const all = [...ps.map(p => p.peer), net.me].sort(), k = 1 - Math.exp(-dt * 12);
  for (const id in avatars) if (!ps.some(p => p.peer === id)) { if (playing()) alertMsg(`${avatars[id].n} left the crew`); dropAvatar(id); }
  let html = '';
  for (const p of ps) {
    const s = p.presence.me; if (s.m === 'join') continue; let a = avatars[p.peer]; const x = num(s.x), y = num(s.y), z = num(s.z), yaw = num(s.w);
    if (!a) { const n = clean(p.presence.n); a = avatars[p.peer] = { n, m: person(COL[all.indexOf(p.peer) % 4], 0x3a3532, 0x5b3a26, { gun: 1 }), x, y, z, f: num(s.f), w: 0 }; a.m.rotation.order = 'YXZ'; scene.add(a.m); did('crew'); if (!guest() || p.peer !== net.host) { alertMsg(`${n} joined the crew`); beep(520, 780, .2, .2, 'triangle'); } }
    outfit(a, s); const g = a.m, fly = s.m === 'fly' || s.m === 'won' || s.m === 'menu'; g.visible = !fly && s.m !== 'dead';
    if (s.m === 'ride') { const q = seatPos(seatOf(p.peer)); a.x = q.x; a.y = q.y; a.z = q.z; g.position.copy(q); g.rotation.set(P.pitch, yaw, P.roll); g.legs.forEach(l => l.rotation.x = 0); }
    else { const ox = a.x, oz = a.z, far = Math.hypot(x - a.x, z - a.z) > 25; a.x = far ? x : lerp(a.x, x, k); a.y = far ? y : lerp(a.y, y, k); a.z = far ? z : lerp(a.z, z, k); const mv = Math.hypot(a.x - ox, a.z - oz); a.w += mv * 2.2; g.legs[0].rotation.x = mv > .005 ? Math.sin(a.w) * .7 : 0; g.legs[1].rotation.x = -g.legs[0].rotation.x; g.position.set(a.x, a.y + (s.m === 'down' ? .3 : 0), a.z); g.rotation.set(s.m === 'down' ? 1.5 : 0, yaw, 0); }
    if (num(s.f) > a.f) { const e = V(a.x, a.y + 1.5, a.z), pi = num(s.p), d = V(-Math.sin(yaw) * Math.cos(pi), Math.sin(pi), -Math.cos(yaw) * Math.cos(pi)); tracer(e.clone().addScaledVector(d, 1.5), e.clone().addScaledVector(d, 90), 0xffe6a0, .03); bang(.7); if (hosting()) field().foes.forEach(q => { if (Math.hypot(q.x - a.x, q.z - a.z) < 60) q.st = 'fight'; }); }
    a.f = num(s.f); html += `<div>${a.n.replace(/&/g, '&amp;')}${JOBS[s.j] ? `<small>${JOBS[s.j].n}</small>` : ''}${a.title ? `<small class="tt">${a.title}</small>` : ''}<div class="bar"><i style="width:${clamp(num(s.h), 0, 100)}%"></i></div></div>`;
  }
  if (direct() && hosting()) html = `<div>Code ${net.code.toUpperCase()}</div>` + html;
  if (html !== net.html) { net.html = html; $('mates').innerHTML = html; }
}

/* ---------- sky and world upkeep ---------- */
const C = h => new THREE.Color(h), DAY = [C(0x3f93c8), C(0xcfe6e6)], DUSK = [C(0x3d4468), C(0xf58a4b)], NITE = [C(0x070c1c), C(0x22304f)], ca = C(0), cb = C(0), ash = C(0x8b7f76), wh = C(0xffffff);
const wetC = C(0x3d6f7c);
let indoor = 0; // eyes adjust inside buildings
function light() {
  const a = (S.time - .25) * Math.PI * 2, h = Math.sin(a), day = smooth(.02, .4, h), n = 1 - smooth(-.25, .02, h), b = 1 - Math.min(1, Math.abs(bio(cam.position.z) - 3) * 1.6);
  ca.copy(DUSK[0]).lerp(DAY[0], day).lerp(NITE[0], n); cb.copy(DUSK[1]).lerp(DAY[1], day).lerp(NITE[1], n); if (b > 0) { cb.lerp(ash, b * .6 * (1 - n)); ca.lerp(ash, b * .4 * (1 - n)); }
  sky.material.uniforms.a.value.copy(ca); sky.material.uniforms.b.value.copy(cb); scene.fog.color.copy(cb); sky.position.copy(cam.position);
  const up = h > -.05, d = V(Math.cos(a) * .75, Math.max(.16, Math.abs(h)), -.6).normalize(); // low sun by day, moon by night
  sun.position.copy(cam.position).addScaledVector(d, 250); sun.target.position.copy(mode === 'foot' || mode === 'ride' || mode === 'down' ? cam.position : plane.position); sun.position.copy(sun.target.position).addScaledVector(d, 250);
  sun.color.set(up ? 0xffb070 : 0x8fb0e8).lerp(wh, up ? day * .85 : 0); sun.intensity = up ? .68 + .1 * day : .3; hemi.intensity = lerp(.42, .52, 1 - n); hemi.color.copy(cb).lerp(wh, .5); { const f = siteAt(cam.position.z), c = cam.position, inn = c.y < 6 && (f.pads || []).some(p => Math.abs(c.x - p[0]) < p[2] - .3 && Math.abs(c.z - p[1]) < p[3] - .3); indoor = lerp(indoor, inn ? 1 : 0, .06); hemi.intensity *= 1 + indoor * 1.1; hemi.groundColor.setHex(0x8a7560).lerp(wh, indoor * .4); if (deep(c.x)) { sun.intensity = 0; hemi.intensity = plainer ? 1.05 : lite ? .95 : .62; hemi.color.setHex(0xffd9ae); hemi.groundColor.setHex(0x8a6a50); scene.fog.color.setHex(0x0d0a08); } }
  if (lite && !plainer && !deep(cam.position.x)) hemi.intensity *= 1.12 + n * .5; // no lamp to help at night
  disc.position.copy(cam.position).addScaledVector(d, 3300); disc.lookAt(cam.position); disc.material.color.set(up ? 0xffe0a0 : 0xdfe8f5); disc.scale.setScalar(up ? .55 : .4); const sk = sky.material.uniforms; sk.d.value.copy(d); sk.g.value.set(up ? 0xffc890 : 0x223048).multiplyScalar(up ? 1 : .6); clock.value = performance.now() / 1000 % 1e4; cloudM.forEach(m => m.color.copy(cb).lerp(wh, day * .72 + .12 * (1 - n))); water.material.color.copy(ca).multiplyScalar(.45).lerp(wetC, .5); growGrass();
  litM.emissiveIntensity = n * .95; litM.visible = n > .25; lamp.intensity = deep(cam.position.x) ? 1.3 : n * 1.5 * (mode === 'menu' ? 0 : 1);
  const o = mode === 'foot' || mode === 'ride' || mode === 'down' ? cam.position : plane.position; lamp.position.copy(o); if (looking()) { const q = V(0, 0, -20).applyQuaternion(cam.quaternion); lamp.target.position.copy(o).add(q); } else lamp.target.position.copy(o).add(V(-Math.sin(P.yaw) * 30, -5, -Math.cos(P.yaw) * 30));
  const z = cam.position.z; if (low) { cam.updateMatrixWorld(); seen.setFromProjectionMatrix(M4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); } for (const s of slices) s.g.visible = Math.abs(s.z - z) < haze + 400 && !deep(cam.position.x) && (!low || seen.intersectsBox(s.bb)); for (const f of SITES) { const v = Math.abs(f.z - z) < (!plainer && Q !== 2 ? haze + 250 : f.i > LAST ? 1500 : 1900); f.g.visible = v; f.foes.forEach(e => e.m.visible = v); } for (const k of flakZones) k.g.visible = Math.abs(k.z - z) < (low && !plainer ? haze + 100 : Math.max(2600, haze + 400));
  front.position.set(0, 0, S.front); front.visible = S.front - z < 2600;
}

/* ---------- dials ---------- */
const DIAL = [['speed', 'mph', ['0', '80', '160']], ['alt', 'feet', ['0', '400', '800']], ['fuel', 'fuel', ['E', '½', 'F']], ['heat', 'temp', ['C', '', 'H']]];
$('panel').innerHTML = DIAL.map(([id, n, l]) => `<svg viewBox="0 0 100 100" role="img" aria-label="${n} gauge"><circle cx="50" cy="50" r="49" fill="#22100c"/><circle cx="50" cy="50" r="45" fill="#c9b48a"/><circle cx="50" cy="50" r="42" fill="#fff1d6"/>${id === 'fuel' ? '<path d="M20.300 79.700A42 42 0 0 1 11.200 66L18.600 63A34 34 0 0 0 26 74z" fill="#e0482c"/>' : id === 'heat' ? '<path d="M79.700 79.700A42 42 0 0 0 91 58L83 56.500A34 34 0 0 1 74 74z" fill="#e0482c"/>' : ''}${Array.from({ length: 11 }, (_, i) => `<path d="M50 11v${i % 5 ? 5 : 9}" stroke="#1d1512" stroke-width="${i % 5 ? 1.5 : 3}" transform="rotate(${-135 + i * 27} 50 50)"/>`).join('')}<g font-family="Barlow,Arial" font-weight="700" font-size="13" fill="#1d1512" text-anchor="middle"><text x="33" y="70">${l[0]}</text><text x="50" y="33">${l[1]}</text><text x="67" y="70">${l[2]}</text><text x="50" y="88">${n}</text></g><path id="d-${id}" d="M47.500 58 49 16h2l1.500 42z" fill="#c8371f"/><circle cx="50" cy="50" r="5" fill="#1d1512"/></svg>`).join('') + `<div class="conds"><div>Throttle<div class="bar"><i id="b-thr"></i></div></div><div>Engine<div class="bar"><i id="b-eng"></i></div></div><div>Airframe<div class="bar"><i id="b-hull"></i></div></div></div>`;
const needle = (id, v) => $('d-' + id).setAttribute('transform', `rotate(${-135 + 270 * clamp(v, 0, 1)} 50 50)`), bar = (id, v) => { $('b-' + id).style.width = clamp(v, 0, 100) + '%'; $('b-' + id).parentNode.classList.toggle('low', id !== 'thr' && v < 35); };
const v3 = V(0, 0, 0);
function hud(dt) {
  alertT -= dt; if (alertT < 0) $('alert').textContent = ''; talkT -= dt; if (talkT < 0) $('talk').hidden = true;
  if ((mode === 'fly' || mode === 'ride') && !P.on && alertT < 0) { $('alert').className = 'bad'; $('alert').textContent = S.fuel <= 0 ? 'No fuel' : P.ground ? tt('Tap R to start the engine') : tt('Engine out! Tap R'); }
  const z = mode === 'fly' || mode === 'ride' || mode === 'won' || mode === 'dead' && !plane.visible ? P.z : ME.z, x = mode === 'fly' ? P.x : ME.x, pr = clamp(-z / END, 0, 1); $('me').style.left = pr * 100 + '%'; $('burn').style.width = clamp(-S.front / END, 0, 1) * 100 + '%';
  [...$('dots').querySelectorAll('u')].forEach((d, i) => d.className = i <= S.at ? 'done' : ''); const nx = FIELDS[Math.min(LAST, S.at + 1)], gap = Math.max(0, S.front - z);
  $('where').textContent = `${nx.name}: ${(Math.hypot(nx.z - z, nx.x - x) / 100).toFixed(1)} km. Front line: ${(gap / 100).toFixed(1)} km behind`; $('where').style.color = gap < 600 ? '#ffb08f' : '';
  $('cash').textContent = '$' + S.money; $('ammo').textContent = S.ammo; $('gname').textContent = mode === 'fly' ? (S.up.belt ? "Grandpa's machine gun" : "Grandpa's shotgun") : holding() ? thing(holding()).n : FIST.n; if (seenK >= 0 && S.kills > seenK) did('kill', S.kills - seenK); seenK = S.kills; if (S.money > (stats.rich || 0) && S.money >= 20) did('rich', S.money, 1); { const b = $('btns').querySelector('.fire'), l = mode !== 'fly' && holding() && !GUNS[holding()] ? 'Use' : 'Fire'; if (b && b.textContent !== l) b.textContent = l; } $('hud').classList.toggle('dead', !P.on); $('hud').classList.toggle('flying', mode === 'fly');
  if ($('hpn').dataset.j !== S.job) { $('hpn').dataset.j = S.job; $('hpn').textContent = `Health (${JOBS[S.job].n.toLowerCase()})`; }
  $('hpb').style.width = clamp(S.hp, 0, 100) + '%'; $('hurt').style.opacity = hurt; hurt = Math.max(0, hurt - dt * 1.6);
  $('goal').textContent = mode === 'foot' ? (S.fuel < 60 ? `Tank is ${Math.round(S.fuel)}% full. Find fuel cans and pour them in` : `Tank is ${Math.round(S.fuel)}% full. Climb in when you're ready`) : mode === 'fly' && P.ground && P.v < 3 && P.air > 1 ? pad ? `Press ${pad.x} to climb out` : touch ? '' : 'Press E to climb out' : '';
  if (mode === 'fly' || mode === 'ride') { $('prompt').textContent = P.ground && P.v < 3 && touch && !pad ? 'Climb out' : ''; needle('speed', P.v / 80); needle('alt', Math.max(0, P.y - 1.9) / 270); needle('fuel', S.fuel / cap()); needle('heat', P.heat / 105); bar('thr', P.thr * 100); bar('eng', S.eng); bar('hull', S.hull); }
  beacon.position.set(nx.x + 42, 0, nx.z + 60); beacon.visible = playing() && nx.z - z > -2200;
  const m1 = marker($('mark'), nx, nx.name, 230, z, x), tw = TOWNS.find(t => t.z < z && t.z > nx.z - 1);
  if (tw) marker($('mark2'), tw, `${tw.name} (${tw.kind === 'town' ? 'store' : 'empty'})`, 190, z, x, m1); else $('mark2').hidden = true;
  const fd = mode === 'foot' && !deep(ME.x) && field(); if (fd && fd.den && Math.abs(ME.z - fd.z) < 260) marker($('mark2'), { x: fd.den.x, z: fd.den.z - 60 }, 'Dungeon', 0, z, x, null, 4, Math.hypot(ME.x - fd.den.x, ME.z - fd.den.z) < 12);
}
function marker(el, f, name, near, z, x, other, low, off) {
  el.hidden = low ? off : mode === 'foot' || mode === 'won' || Math.hypot(f.z - z, f.x - x) < near; if (el.hidden) return null;
  v3.set(f.x, low || (other ? 14 : 30), f.z + 60); const beh = v3.clone().sub(cam.position).dot(cam.getWorldDirection(V(0, 0, 0))) < 0; v3.project(cam); const w = $('stage').clientWidth, h = $('stage').clientHeight; let mx = (v3.x * .5 + .5) * w, my = (-v3.y * .5 + .5) * h; if (beh) { mx = mx > w / 2 ? 0 : w; my = h * .45; }
  mx = clamp(mx, 110, w - 80); my = clamp(my, 130, h * .6); if (other && Math.abs(mx - other[0]) < 170 && Math.abs(my - other[1]) < 46) my = other[1] + 46;
  el.textContent = name; el.style.transform = `translate(${mx}px,${my}px) translate(-50%,-10px)`; return [mx, my];
}

/* ---------- main loop ---------- */
let last = performance.now(), mt = 0; const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const camP = V(0, 10, 20), look = V(0, 0, 0);
const tall = () => cam.aspect < .8 ? 1.15 : 1;
function tick(dt) {
  if (mode === 'menu') {
    mt += calm ? 0 : dt; S.time = .725; S.front = -500; P.x = Math.sin(mt * .15) * 25; P.y = 78 + Math.sin(mt * .7) * 2; P.z = -1100 - (mt * 26) % 900; S.front = P.z + 780; P.on = true; P.yaw = 0; plane.position.set(P.x, P.y, P.z); plane.rotation.set(.03 + Math.sin(mt * .9) * .03, 0, Math.sin(mt * .6) * .09);
    const wide = cam.aspect > 1.05, a = .72 + Math.sin(mt * .08) * .12, r = wide ? 17 : 24; cam.position.set(P.x - Math.sin(a) * r, P.y + 2.4, P.z - Math.cos(a) * r); cam.lookAt(P.x, P.y, P.z); if (wide) { cam.rotateY(.3); } else cam.rotateX(-.16); cam.fov = 55; cam.updateProjectionMatrix();
    S.eng = 40; S.hull = 75;
  } else if (!frozen()) {
    if (net) netTick(dt); if (guest() && !net.w) return;
    if (playing() && !guest()) { S.secs += dt; S.time = (S.time + dt / 330) % 1; if (S.secs > 45 || S.at) S.front = Math.max(-END + 500, S.front - (8 + Math.max(0, S.front - (mode === 'fly' ? P.z : ME.z)) * .004) * dif().front * dt); }
    if (is('med') && playing() && mode !== 'down') S.hp = Math.min(100, S.hp + dt);
    if (mode === 'fly') fly(dt); if (mode === 'foot') foot(dt); if (mode === 'ride') riding(dt); if (guest()) mirrorMove(dt); else if (playing()) foes(dt, field()); airTick(dt); nadeTick(dt);
    const z = mode === 'fly' || mode === 'ride' ? P.z : ME.z;
    if (playing() && z > S.front && S.at < LAST) { once('front', 'The front line caught us! Go, go!'); if (R() < dt * 2.5) { const o = mode === 'fly' || mode === 'ride' ? P : ME; boom(o.x + R(-16, 16), o.y + 2, o.z + R(-16, 16), 1.2); blast(); mode === 'fly' || mode === 'ride' ? hitPlane(4, 'The front line caught up with you.') : hitMe(9, 'The front line caught up with you.'); } }
    if ((mode === 'foot' || mode === 'down') && !guest()) { plane.position.set(P.x, P.y, P.z); plane.rotation.set(.07, P.yaw, 0); }
    if (mode === 'won' || mode === 'dead') P.thr = 0;
    // cameras
    shake = Math.max(0, shake - dt * 1.4); const sh = calm ? 0 : shake * .7;
    if (mode === 'down') { cam.position.set(ME.x, ME.y + .6, ME.z); cam.rotation.set(.15, ME.yaw, .5, 'YXZ'); }
    else if (looking()) { const rd = mode === 'ride'; cam.fov = lerp(cam.fov, (opt.fov + (ME.run && !rd ? 6 : 0)) * tall(), .1); cam.position.set(ME.x + (rd ? R(-sh, sh) * .3 : 0), ME.y + (rd ? 1.4 : 1.75 + Math.sin(ME.bob) * .06), ME.z); cam.rotation.set(ME.pitch, ME.yaw + (rd ? P.yaw : 0), 0, 'YXZ'); ME.kick = Math.max(0, (ME.kick || 0) - dt * 6); hands.position.set(.32, -.3 + Math.cos(ME.bob) * .012, -.6 + ME.kick * .1); hands.rotation.x = arm().melee ? -ME.kick * 1.3 : ME.kick * .18; }
    else if (mode === 'fly' || mode === 'won') { const a = P.yaw, d = mode === 'won' ? -13 : 15; camP.set(P.x + Math.sin(a) * d + (mode === 'won' ? 8 : 0), P.y + 4.6 - P.pitch * 5, P.z + Math.cos(a) * d); const gg = ground(camP.x, camP.z) + 1.5; if (camP.y < gg) camP.y = gg; if (cam.position.distanceTo(camP) > 60) cam.position.copy(camP); else cam.position.lerp(camP, 1 - Math.exp(-dt * 9)); cam.fov = lerp(cam.fov, (62 + P.v * .16) * zoom() * tall(), .1); look.set(P.x - Math.sin(a) * 14, P.y + 1.6 + P.pitch * 9, P.z - Math.cos(a) * 14); if (mode === 'won') look.set(P.x, P.y + 1, P.z); cam.up.set(0, 1, 0); cam.lookAt(look); cam.rotateZ(P.roll * .22); cam.position.x += R(-sh, sh); cam.position.y += R(-sh, sh); }
    cam.updateProjectionMatrix();
  }
  dress();
  if (!frozen()) {
    P.spin = P.on ? lerp(P.spin, 14 + P.thr * 26, .05) : P.spin * (P.ground ? .95 : .985); prop.rotation.z += P.spin * dt; prop.disc.visible = P.spin > 10; prop.disc.material.opacity = .1 + P.thr * .1;
    rips.forEach((r, i) => r.visible = S.hull < 72 - i * 17);
    const bad = (P.heat > 90 ? .5 : 0) + (100 - S.eng) / 260 + (S.hull < 35 ? .3 : 0); if (plane.visible && P.on && R() < bad * dt * 60) { const q = V(R(-.7, .7), .7, -2.8).applyEuler(plane.rotation).add(plane.position); puff(q.x, q.y, q.z, R(-1, 1), R(.5, 2), R(1, 3), .45, 2.4, R(.6, 1.3), S.eng < 30 || P.heat > 90 ? 0x2a2422 : 0xb5aaa0, .55); }
    for (const p of parts) if (p.m.visible) { p.t += dt; if (p.t > p.l) p.m.visible = false; else { p.m.position.addScaledVector(p.v, dt); p.v.multiplyScalar(1 - dt * 1.2); p.m.scale.setScalar(p.s + p.g * p.t); p.m.material.opacity = p.o * (1 - p.t / p.l); } }
    for (const t of tracers) if (t.m.visible && (t.t -= dt) < 0) t.m.visible = false;
  }
  if (engG) { const on = (mode === 'fly' || mode === 'ride') && !frozen(), t = AC.currentTime; engG.gain.setTargetAtTime(on && P.on ? .13 + P.thr * .13 : 0, t, .06); const f = 38 + P.spin * 1.5 + (S.eng < 50 ? R(-5, 5) : 0); eng.forEach(o => o.frequency.setTargetAtTime(f * o.k, t, .05)); }
  light(); if (mode !== 'menu') { hudT += dt; if (!low || ++hudN % 3 === 0 || hudSel !== S.sel) { hudSel = S.sel; hud(hudT); hudT = 0; } }
}
let toldSlow = false, warmed = false; // hand the graphics chip every surface before play starts
function warm() { if (plainer || warmed) return; warmed = true; for (const k in KINDS) gl.initTexture(surface(k)); gl.compile(scene, cam); }
let hudSel = -1, hudT = 0, hudN = 0, slow = 0, fast = 0; // lower the resolution if this computer is struggling
// after that, give up shadows, then grass and a little more sharpness
function pace(ms) {
  if (ms > 1500 || document.hidden) return; if (ms > 30) slow += ms > 90 ? 3 : 1; else fast++; if (slow + fast <= 90) return; const bad = slow > 55; slow = fast = 0; if (!bad || plainer) return;
  if (low) { const p = gl.getPixelRatio(), least = 560 / innerWidth; if (p > least + .01) { gl.setPixelRatio(Math.max(least, p * .8)); fit(); } return; }
  const r = gl.getPixelRatio(); if (r > .8) gl.setPixelRatio(Math.max(.75, r * .8)); else if (thrift < 1) { thrift = 1; sun.castShadow = false; } else if (thrift < 2) { thrift = 2; turf.visible = false; gl.setPixelRatio(.6); } else { if (gfx === 'auto' && !toldSlow) { toldSlow = true; try { localStorage.setItem('rustbird-slow', Math.min(2, wasSlow + 1)); } catch (e) {} } return; } fit();
}
function loop(t) { pace(t - last); requestAnimationFrame(loop); pollPad(t); const all = Math.min(.2, (t - last) / 1000); last = t; if (all <= 0 || (mode === 'menu' && scrollY > innerHeight)) return; const n = mode === 'menu' ? 1 : Math.ceil(all / .05 - .01); for (let i = 0; i < n; i++) tick(Math.min(.05, all / n)); gl.render(scene, cam); }
document.addEventListener('visibilitychange', () => { if (document.hidden) bankNow(); if (document.hidden && playing()) { idle(); if (!paused && !net) pause(); } });
$('play').onclick = () => pickJob(() => begin()); $('mute').onclick = () => { mute(); $('mute').blur(); }; $('pauseb').onclick = () => { if (!paused) pause(); };
$('play').disabled = false; $('play').textContent = 'Play'; menu(); requestAnimationFrame(loop);
drawJobs();
window.rustbird = { low, Q, KINDS, warm, scene, tele, get map() { return map; }, set nextMap(n) { nextMap = n; }, trees, ground, wreckCount: () => scene.children.length, cam, opt, get gain() { return master && master.gain.value; }, get calls() { return gl.info.render.calls; }, gl, get pad() { return pad; }, get touch() { return touch; }, get chatting() { return chatting; }, get thrift() { return thrift; }, pace, get paused() { return paused; }, get bank() { return bank; }, get S() { return S; }, P, ME, K, T, FIELDS, SITES, tick, act, get mode() { return mode; }, get net() { return net; }, get avatars() { return avatars; }, startCrew, joinCrew, get lobby() { return lobby; }, get jets() { return jets; }, get near() { return near; }, draw: () => gl.render(scene, cam), select, useDoor, stats, badges: won, get worn() { return worn; }, did, GUNS, ITEMS, WARES, get nades() { return nades; } };
})();
