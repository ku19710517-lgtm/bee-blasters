// ============================================================================
//  小蜜蜂出擊 BEE BLASTERS — pure Canvas 2D, zero asset files, fully offline
//  Every sprite is drawn with canvas paths: bee, player ship, bullets, blasts.
// ============================================================================
(() => {
'use strict';

/* ------------------------------------------------------------------ CANVAS */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize(){
  DPR = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  cv.width  = Math.floor(W * DPR);
  cv.height = Math.floor(H * DPR);
  cv.style.width  = W + 'px';
  cv.style.height = H + 'px';
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
addEventListener('resize', resize);
resize();

/* ------------------------------------------------------------------ UTILS */
const TAU = Math.PI * 2;
const rand  = (a,b) => a + Math.random()*(b-a);
const clamp = (v,a,b) => v < a ? a : (v > b ? b : v);
const lerp  = (a,b,t) => a + (b-a)*t;

/* ------------------------------------------------------------------ AUDIO
   Tiny WebAudio blips — no audio files.  Created lazily on first gesture so
   browsers do not block the context. */
const sfx = (() => {
  let ac = null, muted = false;
  const ensure = () => {
    if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    return ac;
  };
  function tone(freq, dur, type='square', vol=0.05, slide=0){
    if (muted) return;
    try{
      const a = ensure();
      const o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, a.currentTime);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30,freq+slide), a.currentTime+dur);
      g.gain.setValueAtTime(vol, a.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime+dur);
      o.connect(g); g.connect(a.destination);
      o.start(); o.stop(a.currentTime+dur);
    }catch(e){ /* audio is a bonus, never a blocker */ }
  }
  function noise(dur=0.28, vol=0.10){
    if (muted) return;
    try{
      const a = ensure();
      const n = Math.floor(a.sampleRate * dur);
      const buf = a.createBuffer(1, n, a.sampleRate);
      const d = buf.getChannelData(0);
      for (let i=0;i<n;i++) d[i] = (Math.random()*2-1) * (1 - i/n);
      const src = a.createBufferSource(); src.buffer = buf;
      const g = a.createGain(); g.gain.value = vol;
      const f = a.createBiquadFilter(); f.type='lowpass'; f.frequency.value=1400;
      src.connect(f); f.connect(g); g.connect(a.destination);
      src.start();
    }catch(e){}
  }
  return {
    shoot(){ tone(880, 0.06, 'square', 0.035, -420); },
    hit(){   tone(320, 0.05, 'triangle', 0.03, -160); },
    boom(){  noise(0.30, 0.11); tone(120, 0.22, 'sawtooth', 0.05, -70); },
    hurt(){  noise(0.42, 0.13); tone(190, 0.35, 'sawtooth', 0.07, -140); },
    wave(){  tone(520, 0.10, 'triangle', 0.05); setTimeout(()=>tone(780,0.14,'triangle',0.05), 90); },
    over(){  tone(300, 0.55, 'sawtooth', 0.07, -230); },
    pickup(){ tone(660, 0.09, 'triangle', 0.05); setTimeout(()=>tone(990,0.12,'triangle',0.05), 80); },
    shield(){ tone(300, 0.26, 'sine', 0.06, 420); tone(700, 0.14, 'triangle', 0.035, -200); },
    boss(){ tone(110, 0.55, 'sawtooth', 0.08, 60); tone(220, 0.30, 'square', 0.04, -80); },
    bossShot(){ tone(240, 0.10, 'sawtooth', 0.035, -60); },
    toggle(){ muted = !muted; return !muted; },
    get muted(){ return muted; },
  };
})();

/* ------------------------------------------------------------------ CONFIG */
const CFG = {
  fireRate: 0.115,        // seconds between player shots
  bulletSpeed: 760,
  beeBulletSpeed: 235,
  playerSpeed: 720,       // keyboard-follow speed
  beeSpeed: 62,           // formation drift speed
  diveSpeed: 300,
  cols: 7, rows: 5,
  beeR: 21,
  hp: 3,                  // bees that take 2 hits
  lives: 3,
  maxLives: 6,            // hard cap so the heart row stays on screen
  dropChance: 0.17,       // chance a killed bee drops an item
  dropFall: 105,          // how fast a dropped item sinks
  itemLife: 7.5,          // seconds before an unpicked item disappears
  itemR: 15,

  /* ------------------------------------------------------------- THE BOSS
     Every 5th wave is a boss wave: one enormous bee king shows up with a
     couple of escorts.  It is big enough to need real aim, it sweeps the
     top of the screen, it dives at the player, and it fires volleys. */
  bossEvery: 5,           // a boss appears on wave 5, 10, 15, ...
  bossHpBase: 40,         // boss HP = base + perWave * wave
  bossHpPerWave: 8,
  bossR: 62,              // the boss is three times the size of a bee (desktop)
  bossRSmall: 46,         // smaller on a phone, so it fits the narrow screen
  bossHoverY: 250,        // desktop: low enough that the health bar clears the HUD
  bossHoverYSmall: 232,   // phone: the gear bar sits lower, so it clears that
  bossSpeed: 74,          // horizontal sweep speed
  bossBulletSpeed: 205,   // its shots are slower than a bee's - dodgeable
  bossFireRate: 1.55,     // seconds between volleys
  bossVolley: 3,          // bullets per volley
  bossDiveEvery: 4.2,     // seconds before it dives at the player
  bossEscortRows: 2,      // a thin escort line above the boss
  bossScore: 300,         // bonus for killing it
};

/* A phone is narrow: the boss is scaled down and hovers lower so its
   health bar never lands on the HUD. */
function bossRadius(){ return W < 560 ? CFG.bossRSmall : CFG.bossR; }
function bossHover(){ return W < 560 ? CFG.bossHoverYSmall : CFG.bossHoverY; }

/* ------------------------------------------------------------------ ITEMS
   Four weapons plus one shield.  A killed bee drops one of these, it falls
   down the screen, and the player has to fly into it to pick it up.
   - SPREAD  : three-way shot
   - RAPID   : much faster fire
   - PIERCE  : bullets punch through several bees
   - SHOTGUN : five fat pellets, wide
   - SHIELD  : not a weapon - it absorbs one hit (the "protective gear") */
const ITEMS = {
  spread: {
    name: '散射', label: '散射槍', col: '#4fd6ff', glyph: 'spread',
    dur: 12, desc: '三向射擊',
  },
  rapid: {
    name: '連射', label: '連射槍', col: '#8ee34a', glyph: 'rapid',
    dur: 10, desc: '射速加倍',
  },
  pierce: {
    name: '穿甲', label: '穿甲彈', col: '#ff9f1c', glyph: 'pierce',
    dur: 12, desc: '子彈貫穿',
  },
  shotgun: {
    name: '散彈', label: '散彈槍', col: '#ff4f8b', glyph: 'shotgun',
    dur: 10, desc: '五發散射',
  },
  shield: {
    name: '護盾', label: '護盾', col: '#ffd23f', glyph: 'shield',
    dur: 0, desc: '擋下一次傷害', shield: 1,
  },
  life: {
    name: '生命', label: '額外生命', col: '#ff7ab8', glyph: 'life',
    dur: 0, desc: '多一條命', life: 1,
  },
};
const ITEM_KEYS = Object.keys(ITEMS);


/* ------------------------------------------------------------------ STATE */
const player = { x: 0, y: 0, r: 17, cool: 0, inv: 0, alive: true };
let bees = [], bullets = [], ebullets = [], blasts = [], floaters = [], stars = [];
let boss = null;             // the boss bee king (only on boss waves)
let items = [];               // falling pickups
let weapon = null;            // current weapon key (null = default)
let weaponT = 0;              // seconds left on the current weapon
let shields = 0;              // protective gear: each one absorbs one hit
let gearTick = 0;             // HUD countdown refresh timer
let dropCount = 0;            // total items ever dropped (stat + test)
let shotCount = 0;            // bullets fired in the most recent shot
let totalShots = 0;           // total shots fired
let score = 0, wave = 1, lives = CFG.lives, best = 0, waveClearT = 0;
let state = 'title';       // title | playing | over | paused
let last = 0, tGlobal = 0, shake = 0, flash = 0, msgT = 0;

try{ best = +(localStorage.getItem('bee_blasters_best') || 0) || 0; }catch(e){}

const el = {
  score: document.getElementById('score'),
  wave:  document.getElementById('wave'),
  best:  document.getElementById('best'),
  bestO: document.getElementById('bestOverlay'),
  hearts: document.getElementById('hearts'),
  overlay: document.getElementById('overlay'),
  go: document.getElementById('go'),
  msg: document.getElementById('msg'),
  msgt: document.getElementById('msgt'),
  msgs: document.getElementById('msgs'),
  flash: document.getElementById('flash'),
  gearWeapon: document.getElementById('gearWeapon'),
  gearShields: document.getElementById('gearShields'),
};

function setMsg(title, sub, dur=1.6){
  el.msgt.textContent = title; el.msgs.textContent = sub || '';
  el.msg.classList.add('show'); msgT = dur;
  // The bee swarm fills the top half of the screen, so the banner goes
  // to the lower third - otherwise it sits on top of the bees.
  el.msg.style.top = '62%';
}
function hideMsg(){ el.msg.classList.remove('show'); msgT = 0; }

/* ------------------------------------------------------------------ INPUT
   mouse.active means "there is an aim point right now".
   touchLow marks the phone case: the finger rests in the bottom third of the
   screen, so it cannot also aim at a bee up in the swarm.  In that mode the
   ship steers left/right with the finger and shoots straight up on its own. */
const mouse = { x: 0, y: 0, active: false, touchLow: false };
const keys = Object.create(null);

addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; mouse.touchLow = false; });
addEventListener('mousedown', () => { if (state === 'title') startGame(); });

/* ------------------------------------------------------------------ TOUCH
   Phones have no mouse.  A finger drag steers the ship and auto-fires.
   Two things matter for it to feel right on a phone:
   - touchstart must set the aim point too, otherwise the first tap does
     nothing until the finger moves;
   - the ship keeps firing at the last contact point after the finger lifts,
     so you can rest your thumb and still shoot. */
function touchPoint(e){
  if (!e.touches.length) return;
  mouse.x = e.touches[0].clientX;
  mouse.y = e.touches[0].clientY;
  mouse.active = true;
  // Finger in the bottom third = steer only, the ship fires upward itself.
  mouse.touchLow = mouse.y > H * 0.62;
}
addEventListener('touchstart', e => {
  touchPoint(e);
  // The overlay button ("開始出擊" / "再戰一局") must keep its normal click
  // behaviour, so do NOT preventDefault when the finger landed on it -
  // preventDefault on touchstart cancels the synthetic click and the button
  // would never fire on a phone.
  const onButton = e.target && e.target.closest && e.target.closest('#go');
  if (onButton){
    // Restart only through the button, so a stray tap on the game-over
    // screen does not silently throw the score away.
    if (state === 'title' || state === 'over') startGame();
    return;                     // let the browser fire the click normally
  }
  if (state === 'title') startGame();
  e.preventDefault();
}, {passive:false});
addEventListener('touchmove', e => {
  touchPoint(e);
  e.preventDefault();
}, {passive:false});
addEventListener('touchend', e => { e.preventDefault(); }, {passive:false});
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space'){
    e.preventDefault();
    if (state === 'title') startGame();
  }
  if (e.code === 'KeyP' && state === 'playing'){ state = 'paused'; setMenu(true); setMsg('暫停', '按 P 繼續', 999); }
  else if (e.code === 'KeyP' && state === 'paused'){ state = 'playing'; setMenu(false); hideMsg(); }
  if (e.code === 'KeyM') sfx.toggle();
});
addEventListener('keyup', e => { keys[e.code] = false; });

el.go.addEventListener('click', startGame);

/* ------------------------------------------------------------------ WAVE */
function makeWave(w){
  bees = [];
  boss = null;
  const {cols, rows, beeR} = CFG;
  const cx = W/2, top = 96;
  const gapX = 78, gapY = 66;
  // Every 5th wave is a boss wave: the king arrives with a thin escort line.
  const isBossWave = (w % CFG.bossEvery === 0);
  const rowsToUse = isBossWave ? CFG.bossEscortRows : rows;
  const originX = cx - (cols-1)*gapX/2;
  for (let r = 0; r < rowsToUse; r++){
    for (let c = 0; c < cols; c++){
      const hx = originX + c*gapX + (r%2 ? gapX*0.5 : 0);
      const hy = top + r*gapY;
      bees.push({
        hx, hy, x: hx, y: hy,
        state: 'form', t: rand(0, 6),
        hp: (r < 1 ? CFG.hp : 1),
        phase: rand(0, TAU), flash: 0,
        vx: 0, vy: 0, dead: false,
      });
    }
  }
  if (isBossWave) spawnBoss(w);
  waveClearT = 0;
}

/* ------------------------------------------------------------------ BOSS
   The bee king.  It is its own entity (not one of the bees) because it
   needs a health bar, a much bigger body, and a sweep-and-dive pattern. */
function spawnBoss(w){
  const hp = CFG.bossHpBase + CFG.bossHpPerWave * w;
  const R = bossRadius();
  boss = {
    x: W/2, y: -R,                   // slides down into place
    hx: W/2, hy: bossHover(),
    r: R,
    hp, maxHp: hp,
    state: 'enter', t: 0,
    dir: 1,
    vx: 0, vy: 0,            // must be numbers: lerp() on undefined gives NaN
    fireT: CFG.bossFireRate,       // first volley comes after a beat
    diveT: CFG.bossDiveEvery,
    phase: rand(0, TAU),
    flash: 0,
    dead: false,
  };
  sfx.boss();
  setMsg('大魔王出現！', `第 ${w} 波 · 蜂王`, 2.0);
}

function updateBoss(dt){
  if (!boss) return;
  const b = boss;
  if (b.flash > 0) b.flash -= dt;
  b.t += dt;

  if (b.state === 'enter'){
    // slide down from the top
    b.y = lerp(b.y, b.hy, Math.min(1, dt*2.4));
    if (Math.abs(b.y - b.hy) < 3){ b.y = b.hy; b.state = 'hover'; b.t = 0; }
  } else if (b.state === 'hover'){
    // sweep left and right, bobbing gently
    b.x += b.dir * CFG.bossSpeed * dt;
    if (b.x < b.r + 20){ b.x = b.r + 20; b.dir = 1; }
    if (b.x > W - b.r - 20){ b.x = W - b.r - 20; b.dir = -1; }
    b.y = b.hy + Math.sin(b.t*1.5 + b.phase) * 12;

    // fire a volley of aimed shots
    b.fireT -= dt;
    if (b.fireT <= 0){
      b.fireT = CFG.bossFireRate;
      const base = Math.atan2(player.y - b.y, player.x - b.x);
      for (let i=0;i<CFG.bossVolley;i++){
        const a = base + (i - (CFG.bossVolley-1)/2) * 0.28;
        ebullets.push({x: b.x + Math.cos(a)*b.r*0.8, y: b.y + Math.sin(a)*b.r*0.8,
                       vx: Math.cos(a)*CFG.bossBulletSpeed,
                       vy: Math.sin(a)*CFG.bossBulletSpeed, life: 6, boss: true});
      }
      sfx.bossShot();
    }

    // now and then, dive at the player
    b.diveT -= dt;
    if (b.diveT <= 0){
      b.diveT = CFG.bossDiveEvery;
      b.state = 'dive'; b.t = 0;
    }
  } else if (b.state === 'dive'){
    const dx = player.x - b.x, dy = player.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const sp = CFG.diveSpeed * 0.85;
    b.vx = lerp(b.vx, (dx/d)*sp, Math.min(1, dt*2.0));
    b.vy = lerp(b.vy, (dy/d)*sp, Math.min(1, dt*2.0));
    b.x += b.vx*dt; b.y += b.vy*dt;
    if (b.t > 1.8 || b.y > H + 90){ b.state = 'return'; b.t = 0; }
  } else if (b.state === 'return'){
    const dx = b.hx - b.x, dy = b.hy - b.y;
    b.x += dx * Math.min(1, dt*2.2);
    b.y += dy * Math.min(1, dt*2.2);
    if (Math.hypot(dx, dy) < 10){ b.state = 'hover'; b.t = 0; }
  }

  // the boss is a moving wall: touching it hurts
  if (player.alive && player.inv <= 0 && !b.dead){
    const dx = b.x - player.x, dy = b.y - player.y;
    const rr = b.r*0.72 + player.r;
    if (dx*dx + dy*dy < rr*rr) hurtPlayer();
  }
}

/* The boss dies: a big explosion, a big bonus, and a guaranteed drop.
   The wave is only cleared once the boss is gone AND the escorts are. */
function killBoss(){
  if (!boss || boss.dead) return;
  boss.dead = true;
  boom(boss.x, boss.y, true);
  boom(boss.x + 30, boss.y + 20, true);
  sfx.boom();
  const pts = CFG.bossScore + wave * 10;
  score += pts;
  floatText(boss.x, boss.y - 20, '+' + pts, '#ff9f1c');
  // The king always drops something good.
  const key = Math.random() < 0.5 ? 'life' : 'shield';
  items.push({key, x: boss.x, y: boss.y, vy: CFG.dropFall, life: CFG.itemLife,
              spin: 0, born: tGlobal});
  dropCount++;
  setMsg('大魔王擊敗！', `+${pts} 分 · 掉落${ITEMS[key].name}`, 2.0);
  syncHud();
}

/* ------------------------------------------------------------------ BLOWS */
function boom(x, y, big){
  blasts.push({x, y, r: 4, max: big ? 74 : 46, life: 1, big: !!big});
  for (let i=0;i<(big?26:14);i++){
    const a = rand(0,TAU), s = rand(60, big?420:260);
    blasts.push({x, y, vx:Math.cos(a)*s, vy:Math.sin(a)*s,
                 r: rand(1.5,4.5), life: rand(0.35,0.8), px:rand(0,TAU),
                 col: Math.random()<0.45 ? '#ffd23f' : (Math.random()<0.5 ? '#ff9f1c' : '#fff3c4')});
  }
  shake = Math.max(shake, big ? 9 : 4);
}
function floatText(x, y, txt, col){
  floaters.push({x, y, txt, col, life: 0.9});
}

/* ------------------------------------------------------------------ PLAYER */
function resetPlayer(){
  player.x = W/2; player.y = H - 92;
  player.cool = 0; player.inv = 1.6; player.alive = true;
}
function setMenu(on){
  document.body.classList.toggle('menu', !!on);
}
function startGame(){
  if (state === 'playing') return;   // a touch + its synthetic click can both fire
  score = 0; wave = 1; lives = CFG.lives;
  bullets = []; ebullets = []; blasts = []; floaters = []; items = [];
  weapon = null; weaponT = 0; shields = 0;
  makeWave(wave);
  resetPlayer();
  state = 'playing';
  setMenu(false);
  el.overlay.classList.add('hide');
  el.go.textContent = '開始出擊';
  hideMsg();
  sfx.wave();
  setMsg('第 1 波', IS_TOUCH ? '手指拖曳＝移動並自動開火' : '移動滑鼠開始！', 1.6);
}

/* Swap the mouse wording for finger wording on a touch device. */
const IS_TOUCH = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
if (IS_TOUCH){
  const h = document.getElementById('hint');
  if (h) h.innerHTML = '手指<b>拖曳</b>＝左右移動　·　會自動往上開火';
  const steps = document.querySelectorAll('#steps .step');
  if (steps[0]) steps[0].innerHTML = '<b>Step 1</b>用手指在螢幕下方左右拖曳';
  if (steps[1]) steps[1].innerHTML = '<b>Step 2</b>飛船會自動朝蜂群開火';
  if (steps[2]) steps[2].innerHTML = '<b>Step 3</b>躲開俯衝的蜂群，射爆它們拿分數';
}

function updatePlayer(dt){
  if (!player.alive) return;
  // Follow the mouse; keyboard nudges if the mouse has not moved.
  const kx = (keys['KeyD']||keys['ArrowRight']?1:0) - (keys['KeyA']||keys['ArrowLeft']?1:0);
  if (kx !== 0){
    player.x += kx * CFG.playerSpeed * dt;
    mouse.active = false;
  } else if (mouse.active){
    player.x = lerp(player.x, mouse.x, Math.min(1, dt*13));
  }
  player.x = clamp(player.x, 26, W-26);
  player.y = H - 92;
  if (player.inv > 0) player.inv -= dt;

  // Auto-fire toward the mouse.  This is what makes the game playable with
  // zero instructions: point, and it shoots.
  player.cool -= dt;
  const aiming = mouse.active && state === 'playing';
  if (player.cool <= 0){
    player.cool = fireInterval();
    let ang = -Math.PI/2;                       // default: straight up
    if (aiming && !mouse.touchLow){
      const dx = mouse.x - player.x, dy = mouse.y - player.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) ang = Math.atan2(dy, dx);
    }
    // touchLow: the finger only steers.  Aim at the nearest bee above the
    // ship so a thumb at the bottom of the screen still kills things.
    if (aiming && mouse.touchLow){
      const target = nearestBeeAbove(player.x, player.y);
      if (target){
        const dx = target.x - player.x, dy = target.y - player.y;
        ang = Math.atan2(dy, dx);
      }
    }
    fireWeapon(ang);
    sfx.shoot();
  }
}

/* ------------------------------------------------------------------ WEAPONS
   Each weapon changes how the shot is produced.  The bullet shape itself is
   carried on the bullet so the renderer can draw it differently. */
function fireInterval(){
  if (weapon === 'rapid') return CFG.fireRate * 0.42;
  if (weapon === 'shotgun') return CFG.fireRate * 1.55;
  return CFG.fireRate;
}
function fireWeapon(ang){
  const before = bullets.length;
  const push = (a, speed, kind, r, pierce) => {
    bullets.push({x: player.x + Math.cos(a)*20, y: player.y + Math.sin(a)*20,
                  vx: Math.cos(a)*speed, vy: Math.sin(a)*speed, life: kind==='pellet' ? 0.75 : 1.4,
                  kind, r: r || 3.1, pierce: pierce || 0, hit: new Set()});
  };
  switch (weapon){
    case 'spread':
      push(ang, CFG.bulletSpeed, 'spread');
      push(ang - 0.30, CFG.bulletSpeed, 'spread');
      push(ang + 0.30, CFG.bulletSpeed, 'spread');
      break;
    case 'shotgun':
      for (const off of [-0.36, -0.18, 0, 0.18, 0.36]) push(ang + off, CFG.bulletSpeed*0.82, 'pellet', 4.4);
      break;
    case 'pierce':
      push(ang, CFG.bulletSpeed*1.12, 'pierce', 4.0, 3);
      break;
    default:
      push(ang, CFG.bulletSpeed, 'normal');
  }
  shotCount = bullets.length - before;      // bullets produced by THIS shot
  totalShots++;
}

/** The live bee closest to a point, used by the phone steering mode. */
function nearestBeeAbove(x, y){
  let best = null, bd = Infinity;
  for (const b of bees){
    // NB: makeWave creates bees with state 'form', not 'formation' - the old
    // check never matched, so thumb mode never actually locked on.
    if (b.dead || b.state !== 'form') continue;
    const dx = b.x - x, dy = b.y - y;
    const d = dx*dx + dy*dy;
    if (dy < -10 && d < bd){ bd = d; best = b; }
  }
  // The boss is always worth shooting at.
  if (boss && !boss.dead && boss.y < y - 10){
    const dx = boss.x - x, dy = boss.y - y;
    const d = dx*dx + dy*dy;
    if (d < bd){ bd = d; best = boss; }
  }
  return best;
}

/* ------------------------------------------------------------------ ITEMS
   The pickup system.  A killed bee may drop an item; the item falls down
   the screen and the player flies into it to collect it.  Weapons replace
   the current weapon for a while; the shield stacks as protective gear. */
function maybeDrop(x, y){
  if (Math.random() > CFG.dropChance) return;
  // Shields and spare lives become more common as the run goes on, so the
  // late waves are survivable with the gear you have collected.
  const pool = [];
  for (const k of ITEM_KEYS){
    if ((k === 'shield' || k === 'life') && wave < 4) continue;
    pool.push(k);
  }
  const key = pool[(Math.random()*pool.length) | 0];
  items.push({key, x, y, vy: CFG.dropFall, life: CFG.itemLife, spin: rand(0,TAU), born: tGlobal});
  dropCount++;
}

function updateItems(dt){
  for (let i=items.length-1; i>=0; i--){
    const it = items[i];
    it.y += it.vy*dt;
    it.spin += dt*2.4;
    it.life -= dt;
    if (it.life <= 0 || it.y > H + 30){ items.splice(i,1); continue; }
    // picked up?
    if (player.alive && state === 'playing'){
      const dx = it.x - player.x, dy = it.y - player.y;
      const rr = CFG.itemR + player.r;
      if (dx*dx + dy*dy < rr*rr){
        collect(it);
        items.splice(i,1);
      }
    }
  }
  // weapon timer
  if (weapon){
    weaponT -= dt;
    gearTick += dt;
    if (gearTick >= 0.25){ gearTick = 0; syncGear(); }   // countdown refresh
    if (weaponT <= 0){
      weapon = null; weaponT = 0;
      setMsg('武器結束', '回到標準射擊', 1.1);
      syncHud();
    }
  }
}

function collect(it){
  const def = ITEMS[it.key];
  sfx.pickup();
  floatText(it.x, it.y - 14, def.name, def.col);
  if (def.shield){
    shields += def.shield;                     // protective gear stacks
    setMsg('取得護盾', `可擋 ${shields} 次傷害`, 1.3);
  } else if (def.life){
    // A spare life.  At the cap it still pays out points so the drop is
    // never a dead pickup.
    if (lives < CFG.maxLives){
      lives++;
      setMsg('額外生命！', `現在有 ${lives} 條命`, 1.3);
    } else {
      score += 50;
      setMsg('生命已滿', '轉成 50 分', 1.2);
    }
  } else {
    weapon = it.key;
    weaponT = def.dur;
    setMsg(def.label, `${def.desc} · ${def.dur} 秒`, 1.3);
  }
  syncHud();
}

/* ------------------------------------------------------------------ BEES */
function updateBees(dt){
  const t = tGlobal;
  // Formation sway
  const sway = Math.sin(t*0.9)*36;
  for (const b of bees){
    if (b.dead) continue;
    if (b.flash > 0) b.flash -= dt;
    if (b.state === 'form'){
      b.x = b.hx + sway;
      b.y = b.hy + Math.sin(t*1.7 + b.phase)*7;
      // occasionally a bee dives
      b.t -= dt;
      if (b.t <= 0){
        b.t = rand(2.2, 5.5);
        if (bees.filter(q=>!q.dead && q.state==='form').length > 2 && Math.random() < 0.55){
          b.state = 'dive'; b.t = 0;
          b.diveAng = rand(-0.5, 0.5);
        }
      }
    } else if (b.state === 'dive'){
      b.t += dt;
      // steer toward the player, then dive past
      const tx = player.x, ty = player.y;
      const dx = tx - b.x, dy = ty - b.y;
      const d = Math.hypot(dx,dy) || 1;
      const sp = CFG.diveSpeed;
      b.vx = lerp(b.vx, (dx/d)*sp*0.9 + b.diveAng*70, Math.min(1, dt*2.2));
      b.vy = lerp(b.vy, (dy/d)*sp, Math.min(1, dt*2.2));
      b.x += b.vx*dt; b.y += b.vy*dt;
      // bees shoot downward while diving
      b.fireT = (b.fireT||0) - dt;
      if (b.fireT <= 0 && b.y > 120){
        b.fireT = rand(1.1, 2.4);
        ebullets.push({x:b.x, y:b.y+CFG.beeR, vx: rand(-40,40), vy: CFG.beeBulletSpeed, life:5});
      }
      if (b.t > 5.5 || b.y > H + 80){
        b.state = 'return'; b.t = 0;
      }
    } else if (b.state === 'return'){
      b.t += dt;
      const dx = b.hx + sway - b.x, dy = b.hy - b.y;
      b.x += dx * Math.min(1, dt*2.6);
      b.y += dy * Math.min(1, dt*2.6);
      if (Math.hypot(dx,dy) < 8){ b.state = 'form'; b.t = rand(1.5, 4); }
    }
    // clamp so bees never wander off the sides
    b.x = clamp(b.x, 22, W-22);
  }

  // Collision with the player
  if (player.alive && player.inv <= 0){
    for (const b of bees){
      if (b.dead) continue;
      const dx = b.x - player.x, dy = b.y - player.y;
      if (dx*dx + dy*dy < (CFG.beeR + player.r)*(CFG.beeR + player.r)){
        hurtPlayer();
        break;
      }
    }
  }
}

function hurtPlayer(){
  if (state !== 'playing') return;      // no more deaths once the game is over
  // Protective gear first: a shield eats the hit instead of a life.
  if (shields > 0){
    shields--;
    player.inv = 1.4;
    boom(player.x, player.y, false);
    sfx.shield();
    flash = 0.22;
    el.flash.style.opacity = '0.22';
    floatText(player.x, player.y - 26, '護盾擋下', '#ffd23f');
    setMsg('護盾擋下！', `還有 ${shields} 面護盾`, 1.1);
    syncHud();
    return;
  }
  lives = Math.max(0, lives - 1);
  player.inv = 2.2;
  boom(player.x, player.y, true);
  sfx.hurt();
  flash = 0.45;
  el.flash.style.opacity = '0.42';
  if (lives <= 0){
    state = 'over';
    if (score > best){ best = score; try{ localStorage.setItem('bee_blasters_best', String(best)); }catch(e){} }
    setMenu(true);
    el.bestO.textContent = best;
    el.msgt.textContent = '遊戲結束';
    el.msgs.textContent = `本局 ${score} 分　·　最高 ${best} 分`;
    el.msg.classList.add('show'); msgT = 999;
    el.msg.style.top = '50%';
    el.overlay.classList.remove('hide');
    document.getElementById('logo').textContent = '再戰一局';
    document.getElementById('tag').textContent = IS_TOUCH ? 'Bee Blasters · 點下面再玩' : 'Bee Blasters · Press START';
    el.go.textContent = '再戰一局';
    sfx.over();
  } else {
    setMsg('被撞到了！', `還有 ${lives} 條命`, 1.3);
  }
  syncHud();
}

/* ------------------------------------------------------------------ SHOTS */
function updateBullets(dt){
  for (let i=bullets.length-1; i>=0; i--){
    const b = bullets[i];
    b.x += b.vx*dt; b.y += b.vy*dt; b.life -= dt;
    if (b.life <= 0 || b.x < -30 || b.x > W+30 || b.y < -30 || b.y > H+30){ bullets.splice(i,1); continue; }
    // hit the boss?
    if (boss && !boss.dead){
      const dx = boss.x - b.x, dy = boss.y - b.y;
      const rr = boss.r + (b.r || 3);
      if (dx*dx + dy*dy < rr*rr){
        boss.hp -= 1;
        boss.flash = 0.12;
        sfx.hit();
        if (boss.hp <= 0) killBoss();
        else boom(b.x, b.y, false);
        if (b.pierce > 0){ b.pierce--; }
        else { bullets.splice(i,1); break; }
      }
    }
    // hit a bee?
    for (const q of bees){
      if (q.dead) continue;
      // a piercing bullet remembers what it already hit and passes through
      if (b.hit && b.hit.has(q)) continue;
      const dx = q.x - b.x, dy = q.y - b.y;
      const rr = CFG.beeR + (b.r || 3);
      if (dx*dx + dy*dy < rr*rr){
        if (b.hit) b.hit.add(q);
        q.hp--; q.flash = 0.12;
        sfx.hit();
        if (q.hp <= 0){
          q.dead = true;
          boom(q.x, q.y, false);
          const pts = 10 + wave*2;
          score += pts;
          floatText(q.x, q.y-8, '+'+pts, '#ffd23f');
          sfx.boom();
          maybeDrop(q.x, q.y);
          syncHud();
        } else {
          boom(b.x, b.y, false);
        }
        if (b.pierce > 0){ b.pierce--; }       // keeps flying through
        else { bullets.splice(i,1); break; }
      }
    }
  }
  // remove dead bees
  for (let i=bees.length-1; i>=0; i--) if (bees[i].dead) bees.splice(i,1);

  // wave cleared?  On a boss wave the boss must be dead as well.
  if (bees.length === 0 && (!boss || boss.dead) && state === 'playing'){
    waveClearT += dt;
    if (waveClearT === dt){           // first frame of the clear
      wave++;
      score += 50 * wave;
      syncHud();
      sfx.wave();
      setMsg(`第 ${wave} 波`, '蜂群來了！', 1.5);
    }
    if (waveClearT > 2.0){
      makeWave(wave);
      sfx.wave();
    }
  }
}

function updateEnemyBullets(dt){
  for (let i=ebullets.length-1; i>=0; i--){
    const b = ebullets[i];
    b.x += b.vx*dt; b.y += b.vy*dt; b.life -= dt;
    if (b.life <= 0 || b.y > H+20){ ebullets.splice(i,1); continue; }
    if (player.alive && player.inv <= 0){
      const dx = b.x - player.x, dy = b.y - player.y;
      if (dx*dx + dy*dy < (player.r+4)*(player.r+4)){
        ebullets.splice(i,1);
        hurtPlayer();
      }
    }
  }
}

function updateFx(dt){
  for (let i=blasts.length-1; i>=0; i--){
    const b = blasts[i];
    if (b.vx !== undefined){ b.x += b.vx*dt; b.y += b.vy*dt; b.vx *= 0.93; b.vy *= 0.93; }
    b.life -= dt*1.7;
    if (b.life <= 0) blasts.splice(i,1);
  }
  for (let i=floaters.length-1; i>=0; i--){
    const f = floaters[i];
    f.y -= 42*dt; f.life -= dt;
    if (f.life <= 0) floaters.splice(i,1);
  }
  if (shake > 0) shake = Math.max(0, shake - dt*26);
  if (flash > 0){ flash = Math.max(0, flash - dt*1.6); el.flash.style.opacity = String(flash*0.9); }
  if (msgT > 0 && msgT < 900){ msgT -= dt; if (msgT <= 0) hideMsg(); }
}

/* ------------------------------------------------------------------ HONEYCOMB
   Background: a hex honeycomb that scrolls slowly.  Cheap, and it makes the
   "bee" theme read instantly without a single image file. */
function drawHoneycomb(time){
  const R = 34, gapX = R*1.5, gapY = R*Math.sqrt(3);
  ctx.save();
  ctx.globalAlpha = 0.17;
  ctx.strokeStyle = '#ffc670';
  ctx.lineWidth = 1.6;
  const off = (time*13) % gapY;
  for (let row = -1; row*gapY < H + gapY + off; row++){
    const y = row*gapY + off;
    for (let col = -1; col*gapX < W + gapX; col++){
      const x = col*gapX + (row%2 ? gapX/2 : 0);
      hexPath(x, y, R*0.92);
      ctx.stroke();
    }
  }
  ctx.restore();
}
function hexPath(cx, cy, r){
  ctx.beginPath();
  for (let i=0;i<6;i++){
    const a = Math.PI/3*i + Math.PI/6;
    const x = cx + Math.cos(a)*r, y = cy + Math.sin(a)*r;
    i ? ctx.lineTo(x,y) : ctx.moveTo(x,y);
  }
  ctx.closePath();
}

/* ------------------------------------------------------------------ SPRITES */
function drawBee(b, t){
  const R = CFG.beeR;
  ctx.save();
  ctx.translate(b.x, b.y);

  if (b.state === 'dive') ctx.rotate(Math.atan2(b.vy, b.vx) - Math.PI/2);

  // wings
  const flap = Math.sin(t*22 + b.phase) * 0.5;
  ctx.fillStyle = 'rgba(215,238,255,0.62)';
  ctx.strokeStyle = 'rgba(160,210,255,0.85)';
  ctx.lineWidth = 1.4;
  for (const s of [-1, 1]){
    ctx.save();
    ctx.translate(s*R*0.5, -R*0.35);
    ctx.rotate(s*(0.5 + flap*0.5));
    ctx.beginPath();
    ctx.ellipse(0, 0, R*0.62, R*0.34, 0, 0, TAU);
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // body
  const g = ctx.createLinearGradient(0, -R, 0, R);
  g.addColorStop(0, '#fff0a8'); g.addColorStop(0.5, '#ffd43f'); g.addColorStop(1, '#f0a000');
  ctx.fillStyle = b.flash > 0 ? '#ffffff' : g;
  ctx.beginPath();
  ctx.ellipse(0, 0, R*0.78, R*0.62, 0, 0, TAU);
  ctx.fill();

  // stripes
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0,0,R*0.78,R*0.62,0,0,TAU); ctx.clip();
  ctx.fillStyle = '#3a2a00';
  ctx.fillRect(-R*0.78, -R*0.16, R*1.56, R*0.17);
  ctx.fillRect(-R*0.78,  R*0.12, R*1.56, R*0.15);
  ctx.restore();

  // outline
  ctx.strokeStyle = 'rgba(60,40,0,0.55)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(0,0,R*0.78,R*0.62,0,0,TAU); ctx.stroke();

  // eyes
  ctx.fillStyle = '#1b1200';
  ctx.beginPath(); ctx.arc(-R*0.30, -R*0.10, R*0.16, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc( R*0.30, -R*0.10, R*0.16, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(-R*0.34, -R*0.16, R*0.06, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc( R*0.26, -R*0.16, R*0.06, 0, TAU); ctx.fill();

  // stinger
  ctx.fillStyle = '#3a2a00';
  ctx.beginPath();
  ctx.moveTo(0, R*0.60); ctx.lineTo(-R*0.13, R*0.92); ctx.lineTo(R*0.13, R*0.92);
  ctx.closePath(); ctx.fill();

  // hp pips
  if (b.hp > 1){
    ctx.fillStyle = '#fff';
    for (let i=0;i<b.hp;i++) ctx.fillRect(-4 + i*9, -R*0.92, 6, 3.5);
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ BOSS ART
   A much bigger bee with a crown and a health bar above it. */
function drawBoss(t){
  if (!boss) return;
  const b = boss;
  const R = b.r;
  ctx.save();
  ctx.translate(b.x, b.y);

  // menace glow
  const glow = ctx.createRadialGradient(0, 0, R*0.5, 0, 0, R*1.7);
  glow.addColorStop(0, 'rgba(255,60,60,0.30)');
  glow.addColorStop(1, 'rgba(255,60,60,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, R*1.7, 0, TAU); ctx.fill();

  // wings (bigger, slower flap - a heavy king)
  const flap = Math.sin(t*11 + b.phase) * 0.5;
  ctx.fillStyle = 'rgba(255,190,190,0.55)';
  ctx.strokeStyle = 'rgba(220,90,90,0.85)';
  ctx.lineWidth = 2.4;
  for (const s of [-1, 1]){
    ctx.save();
    ctx.translate(s*R*0.52, -R*0.34);
    ctx.rotate(s*(0.42 + flap*0.42));
    ctx.beginPath();
    ctx.ellipse(0, 0, R*0.72, R*0.36, 0, 0, TAU);
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // body - a dark, armoured red-gold
  const g = ctx.createLinearGradient(0, -R, 0, R);
  g.addColorStop(0, '#ffe08a'); g.addColorStop(0.45, '#ffb020'); g.addColorStop(1, '#a83000');
  ctx.fillStyle = b.flash > 0 ? '#ffffff' : g;
  ctx.beginPath();
  ctx.ellipse(0, 0, R*0.80, R*0.64, 0, 0, TAU);
  ctx.fill();

  // stripes
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0,0,R*0.80,R*0.64,0,0,TAU); ctx.clip();
  ctx.fillStyle = '#3a1400';
  ctx.fillRect(-R*0.80, -R*0.18, R*1.60, R*0.19);
  ctx.fillRect(-R*0.80,  R*0.12, R*1.60, R*0.17);
  ctx.restore();

  // outline
  ctx.strokeStyle = 'rgba(50,10,0,0.65)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0,0,R*0.80,R*0.64,0,0,TAU); ctx.stroke();

  // angry eyes
  ctx.fillStyle = '#1b0d00';
  ctx.beginPath(); ctx.arc(-R*0.30, -R*0.10, R*0.17, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc( R*0.30, -R*0.10, R*0.17, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(-R*0.34, -R*0.16, R*0.07, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc( R*0.26, -R*0.16, R*0.07, 0, TAU); ctx.fill();

  // crown - this is what makes it read as the boss
  ctx.fillStyle = '#ffd23f';
  ctx.strokeStyle = '#a97a00'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-R*0.42, -R*0.58);
  ctx.lineTo(-R*0.42, -R*1.02);
  ctx.lineTo(-R*0.21, -R*0.74);
  ctx.lineTo(0, -R*1.08);
  ctx.lineTo(R*0.21, -R*0.74);
  ctx.lineTo(R*0.42, -R*1.02);
  ctx.lineTo(R*0.42, -R*0.58);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // crown gems
  ctx.fillStyle = '#ff4f8b';
  ctx.beginPath(); ctx.arc(0, -R*0.80, R*0.09, 0, TAU); ctx.fill();

  // big stinger
  ctx.fillStyle = '#3a1400';
  ctx.beginPath();
  ctx.moveTo(0, R*0.58); ctx.lineTo(-R*0.16, R*1.00); ctx.lineTo(R*0.16, R*1.00);
  ctx.closePath(); ctx.fill();

  ctx.restore();

  // health bar above the boss
  if (!b.dead){
    const bw = R*2.0, bh = 12, bx = b.x - bw/2, by = b.y - R - 30;
    ctx.fillStyle = 'rgba(8,10,20,0.80)';
    ctx.fillRect(bx-2, by-2, bw+4, bh+4);
    ctx.strokeStyle = 'rgba(255,210,63,0.85)'; ctx.lineWidth = 2;
    ctx.strokeRect(bx-2, by-2, bw+4, bh+4);
    const frac = clamp(b.hp / b.maxHp, 0, 1);
    const hg = ctx.createLinearGradient(bx, 0, bx+bw, 0);
    hg.addColorStop(0, '#ff3b30'); hg.addColorStop(1, '#ffd23f');
    ctx.fillStyle = hg;
    ctx.fillRect(bx, by, bw*frac, bh);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('蜂王', b.x, by - 8);
    ctx.textAlign = 'left';
  }
}

function drawPlayer(t){
  if (!player.alive) return;
  const R = player.r;
  ctx.save();
  ctx.translate(player.x, player.y);
  if (player.inv > 0 && Math.floor(t*12)%2 === 0) ctx.globalAlpha = 0.35;

  // engine glow
  const eg = ctx.createRadialGradient(0, R*0.9, 2, 0, R*0.9, R*1.5);
  eg.addColorStop(0,'rgba(255,190,60,0.85)'); eg.addColorStop(1,'rgba(255,120,0,0)');
  ctx.fillStyle = eg;
  ctx.beginPath(); ctx.arc(0, R*0.95, R*1.5, 0, TAU); ctx.fill();

  // wings
  ctx.fillStyle = 'rgba(120,220,255,0.42)';
  ctx.strokeStyle = 'rgba(90,200,255,0.8)'; ctx.lineWidth = 1.5;
  for (const s of [-1,1]){
    ctx.beginPath();
    ctx.moveTo(s*R*0.42, -R*0.2);
    ctx.quadraticCurveTo(s*R*1.7, R*0.15, s*R*0.62, R*0.85);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }

  // fuselage
  const g = ctx.createLinearGradient(0,-R,0,R);
  g.addColorStop(0,'#ffffff'); g.addColorStop(0.45,'#9ae6ff'); g.addColorStop(1,'#3fa9dd');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -R*1.25);
  ctx.quadraticCurveTo(R*0.85, -R*0.1, R*0.62, R*0.72);
  ctx.lineTo(-R*0.62, R*0.72);
  ctx.quadraticCurveTo(-R*0.85, -R*0.1, 0, -R*1.25);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(10,40,70,0.65)'; ctx.lineWidth = 1.8; ctx.stroke();

  // cockpit
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.ellipse(0, -R*0.42, R*0.28, R*0.34, 0, 0, TAU); ctx.fill();

  // cannon
  ctx.fillStyle = '#cfe9ff';
  ctx.fillRect(-R*0.13, -R*1.62, R*0.26, R*0.55);
  ctx.fillStyle = '#ff9f1c';
  ctx.beginPath(); ctx.arc(0, -R*1.62, R*0.16, 0, TAU); ctx.fill();

  ctx.restore();

  // PROTECTIVE GEAR: a shield bubble around the ship.  One ring per shield.
  if (shields > 0) drawShieldAura(t);
}

/* A glowing bubble around the ship - one ring per unspent shield. */
function drawShieldAura(t){
  ctx.save();
  ctx.translate(player.x, player.y);
  for (let i = 0; i < shields; i++){
    const rr = player.r + 9 + i*7;
    const pulse = 1 + Math.sin(t*4 + i)*0.06;
    ctx.strokeStyle = `rgba(255,210,63,${0.75 - i*0.16})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, 0, rr*pulse, 0, TAU); ctx.stroke();
    ctx.fillStyle = `rgba(255,210,63,${0.10 - i*0.025})`;
    ctx.beginPath(); ctx.arc(0, 0, rr*pulse, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ ITEMS
   A dropped pickup: a rotating hexagon badge with the weapon's glyph, plus
   a soft glow so it reads against the dark background. */
function drawItem(it, t){
  const def = ITEMS[it.key];
  const R = CFG.itemR;
  const bob = Math.sin(t*3 + it.spin)*3;
  const fade = it.life < 1.5 ? (0.35 + 0.65*Math.abs(Math.sin(t*9))) : 1;

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(it.x, it.y + bob);

  // glow
  const gg = ctx.createRadialGradient(0,0,2, 0,0, R*2.1);
  gg.addColorStop(0, def.col + '66'); gg.addColorStop(1, def.col + '00');
  ctx.fillStyle = gg;
  ctx.beginPath(); ctx.arc(0,0,R*2.1,0,TAU); ctx.fill();

  // hexagon badge
  ctx.save();
  ctx.rotate(it.spin*0.5);
  ctx.beginPath();
  for (let i=0;i<6;i++){
    const a = Math.PI/3*i + Math.PI/6;
    const x = Math.cos(a)*R, y = Math.sin(a)*R;
    i ? ctx.lineTo(x,y) : ctx.moveTo(x,y);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(12,18,34,0.88)'; ctx.fill();
  ctx.strokeStyle = def.col; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.restore();

  // glyph
  ctx.strokeStyle = def.col; ctx.fillStyle = def.col; ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  switch (def.glyph){
    case 'spread': {
      for (const a of [-0.5, 0, 0.5]){
        ctx.beginPath();
        ctx.moveTo(-Math.sin(a)*7, 7 - Math.cos(a)*7);
        ctx.lineTo( Math.sin(a)*7, 7 + Math.cos(a)*7);
        ctx.stroke();
      }
      break;
    }
    case 'rapid':
      for (let i=0;i<3;i++){
        ctx.beginPath();
        ctx.moveTo(-7, -6 + i*6); ctx.lineTo(5, -8 + i*6);
        ctx.stroke();
      }
      break;
    case 'pierce':
      ctx.beginPath();
      ctx.moveTo(0, -9); ctx.lineTo(0, 8); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-5, -3); ctx.lineTo(0, -9); ctx.lineTo(5, -3);
      ctx.stroke();
      break;
    case 'shotgun':
      for (const a of [-0.55, 0, 0.55]){
        ctx.beginPath();
        ctx.moveTo(0, 6);
        ctx.lineTo(Math.sin(a)*10, 6 - Math.cos(a)*10);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(0, 7, 3.4, 0, TAU); ctx.fill();
      break;
    case 'shield':
      ctx.beginPath();
      ctx.moveTo(0, -9); ctx.lineTo(7, -5); ctx.lineTo(7, 3);
      ctx.quadraticCurveTo(0, 10, -7, 3); ctx.lineTo(-7, -5);
      ctx.closePath(); ctx.stroke();
      break;
    case 'life':
      // a little heart
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.bezierCurveTo(-9, 1, -6, -7, 0, -3);
      ctx.bezierCurveTo(6, -7, 9, 1, 0, 8);
      ctx.closePath();
      ctx.fill();
      break;
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ RETICLE
   The CSS hides the OS pointer during play, so the game draws its own
   aiming reticle at the mouse position: a honey-ring with cross ticks and
   a tiny bee silhouette.  Without this the mouse is simply GONE - which
   is the single worst thing a mouse-driven game can do. */
function drawReticle(t){
  if (!mouse.active) return;
  // In the phone steering mode the finger sits at the bottom of the screen
  // and is not an aim point, so the reticle follows the ship instead.
  const x = mouse.touchLow ? player.x : mouse.x;
  const y = mouse.touchLow ? player.y - 54 : mouse.y;
  const inMenu = state === 'title' || state === 'over' || state === 'paused';
  ctx.save();
  ctx.translate(x, y);

  if (inMenu){
    // menu: a plain pointer so the button is discoverable
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0,0); ctx.lineTo(0,17); ctx.lineTo(4.4,12.8);
    ctx.lineTo(7.2,19.4); ctx.lineTo(9.9,18.1); ctx.lineTo(7.1,11.6);
    ctx.lineTo(12.2,11.4); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    return;
  }

  const pulse = 1 + Math.sin(t*6)*0.05;
  const R = 16 * pulse;

  // dark backing so the reticle reads over a yellow bee as well as over
  // the dark background - white-on-dark alone disappears on a bright bee.
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 5.5;
  ctx.beginPath(); ctx.arc(0,0,R,0,TAU); ctx.stroke();

  // bright main ring
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(0,0,R,0,TAU); ctx.stroke();

  // hot-orange inner accent ring
  ctx.strokeStyle = '#ff9f1c'; ctx.lineWidth = 2.0;
  ctx.beginPath(); ctx.arc(0,0,R*0.68,0,TAU); ctx.stroke();

  // cross ticks: dark underlay + white on top, so they never vanish
  ctx.lineCap='round';
  for (let i=0;i<4;i++){
    const a = Math.PI/2*i;
    const c = Math.cos(a), s = Math.sin(a);
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(c*R*1.22, s*R*1.22); ctx.lineTo(c*R*1.78, s*R*1.78);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(c*R*1.22, s*R*1.22); ctx.lineTo(c*R*1.78, s*R*1.78);
    ctx.stroke();
  }

  // centre: dark disc with a white core = unmistakable aim point
  ctx.fillStyle = 'rgba(0,0,0,0.9)';
  ctx.beginPath(); ctx.arc(0,0,4.6,0,TAU); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0,0,2.4,0,TAU); ctx.fill();

  ctx.restore();
}

/* ------------------------------------------------------------------ RENDER */
function render(t){
  // background gradient
  const bg = ctx.createLinearGradient(0,0,0,H);
  bg.addColorStop(0,'#243650');
  bg.addColorStop(0.55,'#18233c');
  bg.addColorStop(1,'#0d1220');
  ctx.fillStyle = bg; ctx.fillRect(0,0,W,H);

  drawHoneycomb(t);

  // drifting stars
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (const s of stars){
    /* stars keep their own alpha below */
    s.y += s.v*1.0;
    if (s.y > H+2){ s.y = -2; s.x = rand(0,W); }
    ctx.globalAlpha = s.a;
    ctx.fillRect(s.x, s.y, s.s, s.s);
  }
  ctx.globalAlpha = 1;

  ctx.save();
  if (shake > 0.1) ctx.translate(rand(-shake,shake)*0.5, rand(-shake,shake)*0.5);

  // enemy bullets
  for (const b of ebullets){
    ctx.fillStyle = '#ff4f8b';
    ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,79,139,0.35)';
    ctx.beginPath(); ctx.arc(b.x, b.y, 9, 0, TAU); ctx.fill();
  }
  // player bullets
  for (const b of bullets){
    const r = b.r || 3.1;
    if (b.kind === 'pellet'){
      ctx.fillStyle = 'rgba(255,79,139,0.5)';
      ctx.beginPath(); ctx.arc(b.x, b.y, r*1.9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd9e6';
      ctx.beginPath(); ctx.arc(b.x, b.y, r*0.85, 0, TAU); ctx.fill();
    } else if (b.kind === 'spread'){
      ctx.strokeStyle = 'rgba(79,214,255,0.6)'; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(b.x,b.y); ctx.lineTo(b.x-b.vx*0.018, b.y-b.vy*0.018); ctx.stroke();
      ctx.fillStyle = '#d6f6ff';
      ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.fill();
    } else if (b.kind === 'pierce'){
      ctx.strokeStyle = 'rgba(255,159,28,0.7)'; ctx.lineWidth = 4.6;
      ctx.beginPath(); ctx.moveTo(b.x,b.y); ctx.lineTo(b.x-b.vx*0.024, b.y-b.vy*0.024); ctx.stroke();
      ctx.fillStyle = '#ffe9b8';
      ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(255,235,150,0.55)'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(b.x,b.y); ctx.lineTo(b.x-b.vx*0.018, b.y-b.vy*0.018); ctx.stroke();
      ctx.fillStyle = '#fff6c9';
      ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.fill();
    }
  }
  // bees
  for (const b of bees) drawBee(b, t);
  // the boss draws behind the bees but in front of the background
  drawBoss(t);
  // dropped items
  for (const it of items) drawItem(it, t);
  // player
  drawPlayer(t);

  // blasts
  for (const b of blasts){
    if (b.vx !== undefined){
      ctx.globalAlpha = Math.max(0, b.life);
      ctx.fillStyle = b.col;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    } else {
      const rr = b.max * (1 - b.life*0.85);
      ctx.globalAlpha = Math.max(0, b.life) * 0.85;
      ctx.fillStyle = '#ffb347';
      ctx.beginPath(); ctx.arc(b.x, b.y, rr, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(b.x, b.y, rr*0.45, 0, TAU); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // score floaters
  ctx.textAlign = 'center';
  ctx.font = 'bold 19px "Segoe UI", system-ui, sans-serif';
  for (const f of floaters){
    ctx.globalAlpha = Math.max(0, f.life);
    ctx.fillStyle = f.col;
    ctx.fillText(f.txt, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // reticle on top of everything, always visible
  drawReticle(t);
}

/* ------------------------------------------------------------------ HUD */
function syncHud(){
  el.score.textContent = score;
  el.wave.textContent = wave;
  el.best.textContent = best;
  el.bestO.textContent = best;
  syncHearts();
  syncGear();
}

/* The heart row is rebuilt whenever the life count changes, so a spare life
   pickup can push it past the original three. */
function syncHearts(){
  const box = el.hearts;
  if (!box) return;
  const shown = Math.max(lives, CFG.lives);   // always show at least 3 slots
  if (box.childElementCount !== shown){
    box.innerHTML = '';
    for (let i=0;i<shown;i++){
      const s = document.createElement('span');
      s.className = 'heart';
      s.textContent = '🐝';
      box.appendChild(s);
    }
  }
  for (let i=0;i<box.childElementCount;i++){
    box.children[i].classList.toggle('dead', i >= lives);
  }
}

/* The gear chips under the top bar: current weapon + remaining shields. */
function syncGear(){
  const w = el.gearWeapon, s = el.gearShields;
  if (!w || !s) return;
  if (weapon){
    const def = ITEMS[weapon];
    w.classList.add('on');
    w.innerHTML = `<span class="gearIcon" style="background:${def.col}"></span>`
                + `<span class="gname">${def.label}</span>`
                + `<span class="gtime">${Math.ceil(weaponT)}s</span>`;
  } else {
    w.classList.remove('on');
    w.innerHTML = '';
  }
  if (shields > 0){
    s.classList.add('on');
    s.innerHTML = `<span class="gearIcon" style="background:#ffd23f"></span>`
                + `<span class="gname">護盾 ×${shields}</span>`;
  } else {
    s.classList.remove('on');
    s.innerHTML = '';
  }
}

/* ------------------------------------------------------------------ LOOP */
function tick(ts){
  requestAnimationFrame(tick);
  if (!last) last = ts;
  let dt = (ts - last) / 1000;
  last = ts;
  dt = Math.min(dt, 0.05);          // a stalled tab must not teleport bees
  tGlobal += dt;

  if (state === 'playing'){
    updatePlayer(dt);
    updateBees(dt);
    updateBoss(dt);
    updateBullets(dt);
    updateEnemyBullets(dt);
    updateItems(dt);
  } else if (state === 'title'){
    // Idle demo bees so the title screen is not a dead frame.
    for (const b of bees){
      b.x = b.hx + Math.sin(tGlobal*0.9)*36;
      b.y = b.hy + Math.sin(tGlobal*1.7 + b.phase)*7;
    }
  }
  updateFx(dt);
  render(tGlobal);
}

/* ------------------------------------------------------------------ BOOT */
for (let i=0;i<70;i++) stars.push({x:rand(0,W), y:rand(0,H), s:rand(1,2.4), a:rand(0.15,0.65), v:rand(6,26)});
makeWave(1);
resetPlayer();
syncHud();
setMenu(true);
el.bestO.textContent = best;
requestAnimationFrame(tick);

/* ----------------------------------------------------- debug/verification */
window.__bee = {
  get ready(){ return true; },
  get state(){ return state; },
  get score(){ return score; },
  get wave(){ return wave; },
  get lives(){ return lives; },
  get bees(){ return bees.length; },
  bullets: () => bullets.length,
  ebullets: () => ebullets.length,
  blasts: () => blasts.length,
  start: startGame,
  /** Force-spawn a dive so the shooting loop can be tested headlessly. */
  forceDive(){ const b = bees[0]; if (b){ b.state='dive'; b.t=0; } return !!b; },
  /** Move the mouse target and let the auto-fire run. */
  aimAt(x,y){ mouse.x=x; mouse.y=y; mouse.active=true; },
  /** Where the reticle is right now, and whether the menu pointer is up. */
  reticle(){ return { x:Math.round(mouse.x), y:Math.round(mouse.y),
                      active:mouse.active, menu:document.body.classList.contains('menu'),
                      cssCursor:getComputedStyle(document.body).cursor }; },
  /** Player ship position - used by the mobile test to prove the ship follows
      a finger. */
  player(){ return { x: player.x, y: player.y, alive: player.alive }; },
  /* ---------------------------------------------------------------- GEAR */
  /** Current equipment: weapon, its remaining seconds, and shield count. */
  gear(){ return { weapon, weaponT: +weaponT.toFixed(2), shields, items: items.length,
                   itemKeys: items.map(i => i.key) }; },
  /** Bullets produced by the most recent shot - proves each weapon differs. */
  shot(){ return shotCount; },
  /** Total shots fired (test helper - proves RAPID fires faster). */
  shotsFired(){ return totalShots; },
  /** Y of the first falling item (test helper - proves items fall). */
  itemY(){ return items.length ? items[0].y : null; },
  /** Total items ever dropped (stat + test). */
  drops(){ return dropCount; },
  /** Reset the run to a clean, alive state (test helper). */
  reset(){ score = 0; wave = 1; lives = CFG.lives; weapon = null; weaponT = 0; shields = 0;
          items = []; bullets = []; ebullets = []; blasts = []; floaters = []; dropCount = 0;
          totalShots = 0; shotCount = 0; boss = null;
          state = 'playing'; makeWave(1); resetPlayer(); syncHud(); return true; },
  /** Set lives directly (test helper). */
  setLives(n){ lives = n; syncHud(); return lives; },
  /** Spawn a dropped item at a given spot (test helper). */
  dropItem(key, x, y){ if (!ITEMS[key]) return false; items.push({key, x, y, vy: CFG.dropFall, life: CFG.itemLife, spin: 0, born: tGlobal}); return true; },
  /** Give the player a weapon / shields directly (test helper). */
  giveWeapon(key){ if (!ITEMS[key]) return false; weapon = key; weaponT = ITEMS[key].dur; syncHud(); return true; },
  /** Set the remaining seconds on the current weapon (test helper). */
  setWeaponTime(t){ weaponT = t; return weaponT; },
  /** Remove all falling items (test helper - keeps a run deterministic). */
  clearItems(){ items = []; return true; },
  giveShield(n=1){ shields += n; syncHud(); return shields; },
  /** Give the player extra lives (test helper). */
  giveLife(n=1){ lives = Math.min(CFG.maxLives, lives + n); syncHud(); return lives; },
  /** The live heart row, so a test can count the visible hearts. */
  hearts(){ const b = el.hearts; return { count: b ? b.childElementCount : 0,
                                       alive: b ? [...b.children].filter(c => !c.classList.contains('dead')).length : 0,
                                       lives }; },
  /** Run one damage event, to prove the shield absorbs it. */
  hurt(){ hurtPlayer(); return { lives, shields, state }; },
  /** Run N simulated seconds of gameplay deterministically. */
  sim(seconds){
    const dt = 1/60;
    for (let i=0;i<seconds*60;i++){
      tGlobal += dt;
      updatePlayer(dt); updateBees(dt); updateBoss(dt); updateBullets(dt); updateEnemyBullets(dt); updateItems(dt); updateFx(dt);
    }
    return { score, wave, lives, bees: bees.length, state };
  },
  /** Kill one bee to prove the scoring path works. */
  killBee(){
    const b = bees[0]; if (!b) return null;
    b.hp = 1;
    const dx = b.x, dy = b.y;
    bullets.push({x:dx, y:dy, vx:0, vy:0, life:1});
    return {x:dx, y:dy};
  },
  /** Wipe the whole wave so the wave-advance path can be observed.
      Uses the same dead-flag the real collision path uses. */
  clearWave(){ for (const b of bees){ b.dead = true; b.hp = 0; } },
  /** Invulnerability, so a test can observe gameplay without dying. */
  godMode(on){ player.inv = on ? 1e9 : 0; return player.inv; },

  /* ---------------------------------------------------------------- BOSS */
  /** The current boss, or null on a normal wave. */
  boss(){ return boss ? { x:Math.round(boss.x), y:Math.round(boss.y), r:boss.r,
                          hp:boss.hp, maxHp:boss.maxHp, state:boss.state, dead:boss.dead } : null; },
  /** Jump straight to a wave (so a boss wave can be reached without playing). */
  gotoWave(w){ wave = w; makeWave(w); resetPlayer(); syncHud(); return { wave, boss: !!boss }; },
  /** Damage the boss by n points (test helper). */
  damageBoss(n=1){ if (!boss) return null; boss.hp -= n; if (boss.hp <= 0) killBoss(); syncHud(); return boss ? boss.hp : 0; },
  /** Kill the boss outright (test helper). */
  killBoss(){ if (!boss) return false; boss.hp = 0; killBoss(); return true; },
  /** Enemy bullets currently in flight. */
  bossShots: () => ebullets.filter(b => b.boss).length,
};
})();
