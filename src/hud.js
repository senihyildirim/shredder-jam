// DOM side of the game: counters, tutorial hand, menu and modals. Game logic
// talks to it only through this class.

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(actions) {
    this.actions = actions;
    this.frame = $('frame');
    this.coinsEl = $('coins');
    this.levelEl = $('level-name');
    this.hintEl = $('hint');
    this.hintText = $('hint-text');
    this.handEl = $('hand');
    this.menu = $('menu');
    this.levelList = $('level-list');
    this.modals = { win: $('modal-win'), fail: $('modal-fail'), settings: $('modal-settings') };
    this.coins = { shown: 0, target: 0 };
    this.hand = null;

    const bind = (id, action) => $(id).addEventListener('click', () => this.actions[action]());
    bind('btn-settings', 'openSettings');
    bind('win-next', 'next');
    bind('win-replay', 'replay');
    bind('win-home', 'home');
    bind('fail-retry', 'replay');
    bind('fail-home', 'home');
    bind('set-resume', 'resume');
    bind('set-sound', 'toggleSound');
    bind('set-restart', 'replay');
    bind('set-home', 'home');
  }

  setInMenu(on) {
    this.frame.classList.toggle('in-menu', on);
  }

  // -------------------------------------------------------------- counters --

  setCoins(value, animate = false) {
    this.coins.target = value;
    if (!animate) {
      this.coins.shown = value;
      this.coinsEl.textContent = String(value);
    }
  }

  setLevel(number) {
    this.levelEl.textContent = `Level ${number}`;
  }

  // -------------------------------------------------------------- tutorial --

  showHint(html) {
    this.hintText.innerHTML = html;
    this.hintEl.classList.add('show');
  }

  hideHint() {
    this.hintEl.classList.remove('show');
    this.setHandPath(null);
  }

  // Loops the tutorial hand along the given client-space points, in order.
  setHandPath(points) {
    if (!points || !points.length) {
      this.hand = null;
      this.handEl.style.opacity = '0';
      return;
    }
    const origin = this.frame.getBoundingClientRect();
    const local = points.map((p) => ({ x: p.x - origin.left, y: p.y - origin.top }));
    const lengths = [0];
    for (let i = 1; i < local.length; i++) {
      lengths.push(lengths[i - 1] + Math.hypot(local[i].x - local[i - 1].x, local[i].y - local[i - 1].y));
    }
    this.hand = { points: local, lengths, total: lengths[lengths.length - 1], t: 0, speed: origin.width * 0.5 };
  }

  update(dt) {
    const c = this.coins;
    if (c.shown !== c.target) {
      const step = Math.max(1, Math.ceil(Math.abs(c.target - c.shown) * dt * 5));
      c.shown += Math.sign(c.target - c.shown) * Math.min(step, Math.abs(c.target - c.shown));
      this.coinsEl.textContent = String(c.shown);
    }

    const h = this.hand;
    if (!h) return;
    h.t += dt;
    const fadeIn = 0.3;
    const travel = Math.max(0.35, h.total / h.speed);
    const press = 0.3; // the tap itself, at the end of the path
    const fadeOut = 0.3;
    const pause = 0.45;
    const phase = h.t % (fadeIn + travel + press + fadeOut + pause);
    let opacity = 1;
    let along = 0;
    let scale = 1;
    if (phase < fadeIn) {
      opacity = phase / fadeIn;
      scale = 1.25 - 0.25 * opacity;
    } else if (phase < fadeIn + travel) {
      const k = (phase - fadeIn) / travel;
      along = (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2) * h.total;
    } else if (phase < fadeIn + travel + press) {
      along = h.total;
      scale = 1 - 0.14 * Math.sin(((phase - fadeIn - travel) / press) * Math.PI);
    } else if (phase < fadeIn + travel + press + fadeOut) {
      along = h.total;
      opacity = 1 - (phase - fadeIn - travel - press) / fadeOut;
    } else {
      opacity = 0;
    }
    let i = 1;
    while (i < h.lengths.length - 1 && h.lengths[i] < along) i++;
    let x = h.points[0].x;
    let y = h.points[0].y;
    if (h.points.length > 1) {
      const seg = h.lengths[i] - h.lengths[i - 1] || 1;
      const k = Math.min(1, Math.max(0, (along - h.lengths[i - 1]) / seg));
      x = h.points[i - 1].x + (h.points[i].x - h.points[i - 1].x) * k;
      y = h.points[i - 1].y + (h.points[i].y - h.points[i - 1].y) * k;
    }
    const size = this.handEl.offsetWidth;
    this.handEl.style.opacity = String(opacity);
    // The fingertip sits at (37.5%, 6%) of the icon.
    this.handEl.style.transform = `translate(${x - size * 0.375}px, ${y - size * 0.06}px) scale(${scale})`;
  }

  // ---------------------------------------------------------------- screens --

  // levels: [{ id, name, colors, blocks, holes }]
  showMenu(levels, done) {
    this.hideModals();
    this.levelList.replaceChildren(
      ...levels.map((level, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `level-btn ${level.id}${done[level.id] ? ' done' : ''}`;
        const label = document.createElement('span');
        label.innerHTML = `${level.name}<small>${level.blocks} blocks · ${level.holes} holes · ${level.colors.length} colours</small>`;
        const state = document.createElement('span');
        state.className = 'state';
        state.textContent = done[level.id] ? '✓' : '▶';
        btn.append(label, state);
        btn.addEventListener('click', () => this.actions.pickLevel(i));
        return btn;
      }),
    );
    this.menu.classList.add('show');
    this.setInMenu(true);
  }

  hideMenu() {
    this.menu.classList.remove('show');
    this.setInMenu(false);
  }

  showWin({ reward, peak, cells, hasNext }) {
    $('win-reward').textContent = `+${reward}`;
    $('win-text').textContent =
      peak * 2 <= cells ? `Every hole is full, and the belt never carried more than ${peak} pieces. Smooth!` : `Every hole is full. The belt carried up to ${peak} of its ${cells} pieces.`;
    $('win-next').hidden = !hasNext;
    $('win-replay').className = hasNext ? 'btn secondary' : 'btn primary';
    this.modals.win.classList.add('show');
  }

  showFail({ blocksLeft }) {
    const blocks = blocksLeft ? `, with ${blocksLeft} block${blocksLeft === 1 ? '' : 's'} still to shred` : '';
    $('fail-text').textContent = `The belt is full and none of its pieces has a hole to go to${blocks}. Shred the colours that have a hole open!`;
    this.modals.fail.classList.add('show');
  }

  showSettings(soundOn) {
    this.setSoundLabel(soundOn);
    this.modals.settings.classList.add('show');
  }

  hideSettings() {
    this.modals.settings.classList.remove('show');
  }

  setSoundLabel(soundOn) {
    $('set-sound').textContent = `SOUND: ${soundOn ? 'ON' : 'OFF'}`;
  }

  hideModals() {
    for (const modal of Object.values(this.modals)) modal.classList.remove('show');
  }

  hideLoading() {
    $('loading').classList.add('hidden');
  }
}
