// Mallar som alltid skyddar text som spelarna själva har skrivit.
class Markup {
  constructor(text) { this.text = text; }
}
const escape = value => String(value).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const show = value =>
  value instanceof Markup ? value.text
    : Array.isArray(value) ? value.map(show).join('')
      : value === null || value === undefined || value === false ? ''
        : escape(value);
export const html = (parts, ...values) =>
  new Markup(parts.reduce((out, part, i) => out + part + (i < values.length ? show(values[i]) : ''), ''));
export const trusted = text => new Markup(text);

// Ritar bara om när något faktiskt har ändrats.
const drawn = new WeakMap();
export function draw(element, markup) {
  if (drawn.get(element) === markup.text) return false;
  drawn.set(element, markup.text);
  element.innerHTML = markup.text;
  return true;
}

export const number = value => Number(value).toLocaleString('sv-SE', { maximumFractionDigits: 6 }).replace('-', '−');
export const signed = value => (value > 0 ? '+' : '') + number(value);

export const store = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* privat läge: då gäller det bara tills sidan stängs */ }
  }
};

const paths = {
  lock: '<rect x="4" y="11" width="16" height="10" rx="3"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
  check: '<path d="M4 13l5 5L20 6"/>',
  cross: '<path d="M6 6l12 12M18 6L6 18"/>',
  swap: '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>'
};
export const icon = (name, size = 24, width = 2.4) => trusted(
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`);

// Håller kontakten med servern och kopplar upp igen av sig själv.
export function connect({ hello, on }) {
  let socket, heard, timer, wait = 300;

  function open() {
    clearTimeout(timer);
    const mine = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    heard = Date.now();
    mine.onopen = () => mine.send(JSON.stringify({ t: 'hello', ...hello() }));
    mine.onmessage = event => {
      if (mine !== socket) return;
      heard = Date.now();
      const message = JSON.parse(event.data);
      if (message.t === 'state') {
        wait = 300;
        document.documentElement.classList.remove('offline');
      }
      on[message.t]?.(message);
    };
    mine.onclose = () => {
      if (mine !== socket) return;
      document.documentElement.classList.add('offline');
      timer = setTimeout(open, wait);
      wait = Math.min(wait * 1.6, 3000);
    };
  }

  const retry = () => {
    const old = socket;
    socket = null;
    old.close();
    document.documentElement.classList.add('offline');
    open();
  };
  setInterval(() => {
    if (socket.readyState === 1 && Date.now() - heard > 20000) retry();
  }, 2000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (socket.readyState > 1) open();
    else if (Date.now() - heard > 9000) retry();
  });

  open();
  return {
    send(message) {
      if (socket.readyState !== 1) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    hello: () => socket.readyState === 1 && socket.send(JSON.stringify({ t: 'hello', ...hello() }))
  };
}
