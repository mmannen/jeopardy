// Fyrverkerier på TV:n när ett lag har vunnit. Allt räknas i en 720 hög bild, som resten av TV-sidan.
const HEIGHT = 720;
const RISE = .9;       // sekunder från marken till smällen
const DRAG = 2.2;
const OPENING = 12;    // sekunder med tätt fyrverkeri, sedan lugnare så länge vinnaren visas
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const between = (low, high) => low + Math.random() * (high - low);

let team = null;
let request, canvas, context, width, colors, shells, began, next;

// Svarar om det blir fyrverkerier, så att TV-sidan vet om den ska visa konfetti i stället.
export function fireworks(element, winner) {
  const show = winner !== null && !calm.matches;
  if (winner === team) return show;
  team = winner;
  cancelAnimationFrame(request);
  canvas = element;
  context = canvas.getContext('2d');
  resize();
  if (!show) return false;
  const style = getComputedStyle(document.documentElement);
  const color = name => `rgb(${style.getPropertyValue(name).trim().split(/\s+/).join(',')})`;
  const own = color(team === 1 ? '--cyan' : '--pink');
  colors = [own, own, color('--yellow'), color('--green'), '#fff'];
  shells = [];
  began = next = performance.now() / 1000;
  request = requestAnimationFrame(frame);
  return true;
}

// Att ändra storleken tömmer också bilden. 1080 rader räcker även på en 4K-TV.
function resize() {
  if (!canvas) return;
  canvas.height = Math.min(innerHeight * devicePixelRatio, 1080);
  canvas.width = canvas.height * innerWidth / innerHeight;
  width = HEIGHT * innerWidth / innerHeight;
}
addEventListener('resize', resize);

function launch(time) {
  const ring = Math.random() < .3;
  const power = between(380, 620);
  const side = Math.random() < .5 ? -1 : 1;
  return {
    // Mest åt sidorna, så att lagnamnet i mitten går att läsa.
    x: width * (.5 + side * between(.12, .44)),
    y: between(90, 330),
    drift: between(-60, 60),
    burst: time + RISE,
    life: between(1.4, 2),
    color: colors[Math.floor(Math.random() * colors.length)],
    rays: Array.from({ length: ring ? 44 : 90 }, (_, i) => {
      const angle = ring ? i / 44 * Math.PI * 2 : Math.random() * Math.PI * 2;
      const speed = power * (ring ? 1 : Math.sqrt(between(.04, 1)));
      return [Math.cos(angle) * speed, Math.sin(angle) * speed];
    })
  };
}

function frame(now) {
  request = requestAnimationFrame(frame);
  const time = now / 1000;
  if (time >= next) {
    shells.push(launch(time));
    next = time + (time - began < OPENING ? between(.2, .5) : between(.9, 1.6));
  }
  shells = shells.filter(shell => time < shell.burst + shell.life);
  const scale = canvas.height / HEIGHT;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, HEIGHT);
  context.globalCompositeOperation = 'lighter';
  context.lineCap = 'round';
  for (const shell of shells) (time < shell.burst ? drawRocket : drawBurst)(shell, time - shell.burst);
}

// Skenet är breda, svaga streck under det smala. shadowBlur blir för tungt utan grafikkort.
function stroke(color, alpha, thickness, glow = []) {
  context.strokeStyle = color;
  for (const [wider, strength] of [...glow, [1, 1]]) {
    context.globalAlpha = alpha * strength;
    context.lineWidth = thickness * wider;
    context.stroke();
  }
}

function drawRocket(shell, age) {
  const at = t => {
    const left = Math.min(1, Math.max(0, -t / RISE)) ** 2;
    return [shell.x + shell.drift * left, shell.y + (HEIGHT + 20 - shell.y) * left];
  };
  context.beginPath();
  context.moveTo(...at(age - .08));
  context.lineTo(...at(age));
  stroke('#fff', .8, 3, [[3, .15]]);
}

function drawBurst(shell, age) {
  const travel = t => (1 - Math.exp(-DRAG * t)) / DRAG;
  const rays = length => {
    const tail = Math.max(0, age - length);
    const [to, from, fall, fell] = [travel(age), travel(tail), 60 * age ** 2, 60 * tail ** 2];
    context.beginPath();
    for (const [x, y] of shell.rays) {
      context.moveTo(shell.x + x * from, shell.y + y * from + fell);
      context.lineTo(shell.x + x * to, shell.y + y * to + fall);
    }
  };
  const alpha = 1 - (age / shell.life) ** 2;
  rays(.3);
  stroke(shell.color, alpha * .75, 2, [[7, .06], [4, .1]]);
  // Vita gnistor längst ut.
  rays(.02);
  stroke('#fff', alpha, 3.5);
}
