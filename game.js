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
};

/* ------------------------------------------------------------------ STATE */
const player = { x: 0, y: 0, r: 17, cool: 0, inv: 0, alive: true };
let bees = [], bullets = [], ebullets = [], blasts = [], floaters = [], stars = [];
let score = 0, wave = 1, lives = CFG.lives, best = 0, waveClearT = 0;
let state = 'title';       // title | playing | over | paused
let last = 0, tGlobal = 0, shake = 0, flash = 0, msgT = 0;

try{ best = +(localStorage.getItem('bee_blasters_best') || 0) || 0; }catch(e){}

const el = {
  score: document.getElementById('score'),
  wave:  document.getElementById('wave'),
  best:  document.getElementById('best'),
  bestO: document.getElementById('bestOverlay'),
  h: [document.getElementById('h1'), document.getElementById('h2'), document.getElementById('h3')],
  overlay: document.getElementById('overlay'),
  go: document.getElementById('go'),
  msg: document.getElementById('msg'),
  msgt: document.getElementById('msgt'),
  msgs: document.getElementById('msgs'),
  flash: document.getElementById('flash'),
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
  const {cols, rows, beeR} = CFG;
  const cx = W/2, top = 96;
  const gapX = 78, gapY = 66;
  const originX = cx - (cols-1)*gapX/2;
  for (let r = 0; r < rows; r++){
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
  waveClearT = 0;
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
  bullets = []; ebullets = []; blasts = []; floaters = [];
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
    player.cool = CFG.fireRate;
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
    bullets.push({x: player.x + Math.cos(ang)*20, y: player.y + Math.sin(ang)*20,
                  vx: Math.cos(ang)*CFG.bulletSpeed, vy: Math.sin(ang)*CFG.bulletSpeed, life: 1.4});
    sfx.shoot();
  }
}

/** The live bee closest to a point, used by the phone steering mode. */
function nearestBeeAbove(x, y){
  let best = null, bd = Infinity;
  for (const b of bees){
    if (b.dead || b.state !== 'formation') continue;
    const dx = b.x - x, dy = b.y - y;
    const d = dx*dx + dy*dy;
    if (dy < -10 && d < bd){ bd = d; best = b; }
  }
  return best;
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
    // hit a bee?
    for (const q of bees){
      if (q.dead) continue;
      const dx = q.x - b.x, dy = q.y - b.y;
      const rr = CFG.beeR + 4;
      if (dx*dx + dy*dy < rr*rr){
        bullets.splice(i,1);
        q.hp--; q.flash = 0.12;
        sfx.hit();
        if (q.hp <= 0){
          q.dead = true;
          boom(q.x, q.y, false);
          const pts = 10 + wave*2;
          score += pts;
          floatText(q.x, q.y-8, '+'+pts, '#ffd23f');
          sfx.boom();
          syncHud();
        } else {
          boom(b.x, b.y, false);
        }
        break;
      }
    }
  }
  // remove dead bees
  for (let i=bees.length-1; i>=0; i--) if (bees[i].dead) bees.splice(i,1);

  // wave cleared?
  if (bees.length === 0 && state === 'playing'){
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
    ctx.strokeStyle = 'rgba(255,235,150,0.55)'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(b.x,b.y); ctx.lineTo(b.x-b.vx*0.018, b.y-b.vy*0.018); ctx.stroke();
    ctx.fillStyle = '#fff6c9';
    ctx.beginPath(); ctx.arc(b.x, b.y, 3.1, 0, TAU); ctx.fill();
  }
  // bees
  for (const b of bees) drawBee(b, t);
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
  for (let i=0;i<3;i++) el.h[i].classList.toggle('dead', i >= lives);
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
    updateBullets(dt);
    updateEnemyBullets(dt);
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
  /** Run N simulated seconds of gameplay deterministically. */
  sim(seconds){
    const dt = 1/60;
    for (let i=0;i<seconds*60;i++){
      tGlobal += dt;
      updatePlayer(dt); updateBees(dt); updateBullets(dt); updateEnemyBullets(dt); updateFx(dt);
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
};
})();
