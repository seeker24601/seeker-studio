// The face demo on the animation page: named expressions, a mixer for single face parts,
// blinking, and an idle talking loop. Starts on any
// [data-puppet-expressions] element once it is near the screen.
(function () {
  'use strict';

  const TALK_RATE = 26; // letters per second
  const MOUTH_HOLD = 0.075; // shortest time a mouth shape is held, in seconds

  // Never shown: these only drive the mouth during the idle loop.
  const IDLE_LINES = [
    'Good morning. Did you sleep well?',
    'I made tea, if you want some.',
    'Wait, is it Monday already?',
    'You are not going to believe what I found.',
    'Hm. I am not sure about that.',
    'Okay. Give me a minute.',
  ];

  function initExpressionsShowcase(root) {
    const canvas = root.querySelector('canvas');
    if (!canvas || !window.PaperPuppet) return;

    const rigUrl = root.getAttribute('data-rig') || 'assets/art/puppet-rig/rig.json';
    const stage = root.querySelector('.anim-stage');
    const presetRow = root.querySelector('[data-presets]');
    const mixerGrid = root.querySelector('[data-mixer]');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const puppet = new window.PaperPuppet(canvas, {
      figureHeight: 560,
      // Head and chest only.
      box: { x: -150, y: -590, w: 300, h: 300 },
      paperEdge: true,
    });

    const state = {
      activePreset: 'default',
      baseFace: { brows: 'default', eyes: 'default', mouth: 'default', blush: 'off' },
      talk: { line: -1, text: '', age: 0, wait: 1 },
      lip: { shape: 'shut', held: 0, word: -1 },
      nod: { v: 0, target: 0 },
      visible: true,
    };

    function button(text, attrs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn';
      btn.textContent = text;
      for (const [name, value] of Object.entries(attrs)) btn.setAttribute(name, value);
      return btn;
    }

    // One button per named expression.
    if (presetRow && window.PUPPET_EXPRESSIONS) {
      presetRow.innerHTML = '';
      for (const [id, def] of Object.entries(window.PUPPET_EXPRESSIONS)) {
        presetRow.appendChild(button(def.label, { 'data-expr': id, 'aria-pressed': String(id === 'default') }));
      }
    }

    // One row per face part. The two speaking mouths are left out.
    if (mixerGrid && window.PUPPET_FACE_PARTS) {
      mixerGrid.innerHTML = '';
      const mouths = ['default', 'neutral', 'grin', 'open', 'frown'];
      for (const [part, states] of Object.entries(window.PUPPET_FACE_PARTS)) {
        const row = document.createElement('div');
        row.className = 'mixer-row';
        const label = document.createElement('span');
        label.className = 'mixer-part';
        label.textContent = part;
        row.appendChild(label);
        const buttons = document.createElement('div');
        buttons.className = 'btn-row';
        for (const st of part === 'mouth' ? mouths : states) {
          buttons.appendChild(button(st, { 'data-part': part, 'data-state': st, 'aria-pressed': String(state.baseFace[part] === st) }));
        }
        row.appendChild(buttons);
        mixerGrid.appendChild(row);
      }
    }

    function syncUI() {
      root.querySelectorAll('[data-expr]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.getAttribute('data-expr') === state.activePreset));
      });
      root.querySelectorAll('[data-part]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(state.baseFace[btn.getAttribute('data-part')] === btn.getAttribute('data-state')));
      });
    }

    function applyPreset(id) {
      const def = window.PUPPET_EXPRESSIONS && window.PUPPET_EXPRESSIONS[id];
      if (!def) return;
      const before = `${state.baseFace.brows}/${state.baseFace.eyes}/${state.baseFace.blush}`;
      state.activePreset = id;
      state.baseFace = {
        brows: def.parts.brows || 'default',
        eyes: def.parts.eyes || 'default',
        mouth: def.parts.mouth || 'default',
        blush: def.parts.blush || 'off',
      };
      const after = `${state.baseFace.brows}/${state.baseFace.eyes}/${state.baseFace.blush}`;
      // A blink follows a change of expression, as long as the eyes are the drawn ones.
      if (before !== after && state.baseFace.eyes === 'default') puppet.blink();
      syncUI();
    }

    root.addEventListener('click', (e) => {
      const exprBtn = e.target.closest('[data-expr]');
      if (exprBtn) {
        applyPreset(exprBtn.getAttribute('data-expr'));
        return;
      }
      const partBtn = e.target.closest('[data-part]');
      if (partBtn) {
        const part = partBtn.getAttribute('data-part');
        state.baseFace[part] = partBtn.getAttribute('data-state');
        state.activePreset = null;
        if (part !== 'mouth' && state.baseFace.eyes === 'default') puppet.blink();
        syncUI();
        return;
      }
      if (e.target.closest('[data-action="blink"]')) {
        if (state.baseFace.eyes !== 'default') {
          state.baseFace.eyes = 'default';
          state.activePreset = null;
        }
        puppet.blink();
        syncUI();
      }
    });

    // Moves the idle talk on by dt and returns whether a line is being spoken.
    function talkStep(dt) {
      const talk = state.talk;
      if (!talk.text) {
        talk.wait -= dt;
        if (talk.wait > 0) return false;
        talk.line = (talk.line + 1) % IDLE_LINES.length;
        talk.text = IDLE_LINES[talk.line];
        talk.age = 0;
        state.lip = { shape: 'shut', held: 0, word: -1 };
      }
      talk.age += dt;
      const at = Math.floor(talk.age * TALK_RATE);
      if (at >= talk.text.length) {
        talk.text = '';
        talk.wait = 1.4 + Math.random() * 1.8;
        state.lip.shape = 'shut';
        return false;
      }
      const want = window.puppetLipShape(talk.text[at]);
      state.lip.held += dt;
      if (want !== state.lip.shape && state.lip.held >= MOUTH_HOLD) {
        state.lip.shape = want;
        state.lip.held = 0;
      }
      // A small nod on some of the words.
      const word = talk.text.slice(0, at + 1).split(/\s+/).length;
      if (word !== state.lip.word) {
        state.lip.word = word;
        if (Math.random() < 0.45) state.nod.target = 1.6 + Math.random() * 1.4;
      }
      return true;
    }

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        state.visible = entries[0] ? entries[0].isIntersecting : true;
      }, { threshold: 0.05 });
      io.observe(root);
    }

    if ('ResizeObserver' in window && stage) {
      const ro = new ResizeObserver(() => {
        if (puppet.ready) puppet.fitToDisplay();
      });
      ro.observe(stage);
    }

    syncUI();
    root.classList.add('is-ready');

    function start() {
      puppet.load(rigUrl).then(() => {
        if (stage) stage.classList.add('is-live');
        puppet.fitToDisplay();
        const standing = { walking: false, running: false, walkSpeed: 0, facing: -1 };
        puppet.update(1 / 60, standing);

        let last = performance.now();
        function tick(now) {
          const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
          last = now;
          if (state.visible) {
            // With reduced motion the face keeps still: no idle talk and no nodding.
            const talking = !reduceMotion && talkStep(dt);
            state.nod.target *= Math.exp(-dt * 7);
            state.nod.v += (state.nod.target - state.nod.v) * Math.min(1, dt * 14);

            const shown = { ...state.baseFace };
            if (talking) {
              const rest = ['default', 'neutral', 'frown'].includes(shown.mouth) ? shown.mouth : 'default';
              if (state.lip.shape === 'open') shown.mouth = 'say';
              else if (state.lip.shape === 'mid') shown.mouth = 'talk';
              else shown.mouth = rest;
            }
            puppet.face = shown;
            puppet.faceSnap = new Set(talking ? ['mouth'] : []);
            puppet.headNod = talking ? state.nod.v : 0;
            puppet.update(reduceMotion ? 0.001 : dt, standing);
          }
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }).catch((err) => {
        console.error(err);
      });
    }

    whenNear(root, start);
  }

  // Runs fn once the element is within a screen of the viewport.
  function whenNear(el, fn) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { io.disconnect(); fn(); }
    }, { rootMargin: '100% 0px' });
    io.observe(el);
  }

  function boot() {
    document.querySelectorAll('[data-puppet-expressions]').forEach(initExpressionsShowcase);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
