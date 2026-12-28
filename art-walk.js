// The walking puppet on the animation and Art pages. Starts on any [data-puppet-movement]
// element once it is near the screen, so the rig is not downloaded before it is needed.
(function () {
  'use strict';

  const MODES = {
    walk: { label: 'Jointed walk', walking: true, walkStyle: 'rig', walkSpeed: 300 },
    flipbook: { label: 'Flip-book walk', walking: true, walkStyle: 'frames', walkSpeed: 300 },
    idle: { label: 'Idle', walking: false, walkStyle: 'rig', walkSpeed: 0 },
  };

  function initMovementShowcase(root) {
    const canvas = root.querySelector('canvas');
    if (!canvas || !window.PaperPuppet) return;

    const rigUrl = root.getAttribute('data-rig') || 'assets/art/puppet-rig/rig.json';
    const stage = root.querySelector('.anim-stage');
    const floorMarks = root.querySelector('.stage-floor-marks');
    const badge = root.querySelector('[data-badge]');

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const state = {
      mode: 'walk',
      facing: 1,
      speedScale: 1,
      paused: reduceMotion,
      showBones: false,
      bag: false,
      floorX: 0,
      visible: true,
    };

    const puppet = new window.PaperPuppet(canvas, {
      figureHeight: 560,
      box: { x: -340, y: -620, w: 680, h: 680 },
      paperEdge: true,
    });

    function syncUI() {
      root.querySelectorAll('[data-mode]').forEach((btn) => {
        const active = btn.getAttribute('data-mode') === state.mode;
        btn.setAttribute('aria-pressed', String(active));
      });
      root.querySelectorAll('[data-speed]').forEach((btn) => {
        const val = parseFloat(btn.getAttribute('data-speed'));
        const active = !state.paused && Math.abs(val - state.speedScale) < 0.01;
        btn.setAttribute('aria-pressed', String(active));
      });
      const pauseBtn = root.querySelector('[data-action="pause"]');
      if (pauseBtn) {
        pauseBtn.setAttribute('aria-pressed', String(state.paused));
        pauseBtn.textContent = state.paused ? 'Play' : 'Pause';
      }
      const bonesBtn = root.querySelector('[data-action="bones"]');
      if (bonesBtn) {
        bonesBtn.setAttribute('aria-pressed', String(state.showBones));
      }
      const bagBtn = root.querySelector('[data-action="bag"]');
      if (bagBtn) {
        bagBtn.setAttribute('aria-pressed', String(state.bag));
      }
      if (badge) {
        const m = MODES[state.mode];
        const extras = [];
        if (state.paused) extras.push('Paused');
        else if (state.speedScale < 1) extras.push('Half speed');
        if (state.showBones && state.mode !== 'flipbook') extras.push('Bones');
        badge.innerHTML = '<b>' + m.label + '</b>' + (extras.length ? ' · ' + extras.join(' · ') : '');
      }
    }

    function currentInput() {
      const m = MODES[state.mode];
      return {
        walking: m.walking,
        walkSpeed: m.walkSpeed,
        facing: state.facing,
      };
    }

    root.addEventListener('click', (e) => {
      const modeBtn = e.target.closest('[data-mode]');
      if (modeBtn) {
        const next = modeBtn.getAttribute('data-mode');
        if (MODES[next]) {
          state.mode = next;
          puppet.walkStyle = MODES[next].walkStyle;
          if (state.paused) {
            state.paused = false;
          }
          syncUI();
        }
        return;
      }

      const speedBtn = e.target.closest('[data-speed]');
      if (speedBtn) {
        state.speedScale = parseFloat(speedBtn.getAttribute('data-speed')) || 1;
        state.paused = false;
        syncUI();
        return;
      }

      const actionBtn = e.target.closest('[data-action]');
      if (!actionBtn) return;
      const act = actionBtn.getAttribute('data-action');
      if (act === 'turn') {
        state.facing = state.facing === 1 ? -1 : 1;
        if (state.paused && puppet.ready) puppet.update(0.001, currentInput());
      } else if (act === 'pause') {
        state.paused = !state.paused;
      } else if (act === 'bones') {
        state.showBones = !state.showBones;
        puppet.showBones = state.showBones;
        if (state.paused && puppet.ready) puppet.pose();
      } else if (act === 'bag') {
        state.bag = !state.bag;
        puppet.setBagVisible(state.bag);
        if (state.paused && puppet.ready) puppet.pose();
      }
      syncUI();
    });

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        state.visible = entries[0] ? entries[0].isIntersecting : true;
      }, { threshold: 0.05 });
      io.observe(root);
    }

    if ('ResizeObserver' in window && stage) {
      const ro = new ResizeObserver(() => {
        if (puppet.ready) {
          puppet.fitToDisplay();
          if (state.paused) puppet.pose();
        }
      });
      ro.observe(stage);
    }

    syncUI();
    root.classList.add('is-ready');

    function start() {
    puppet.load(rigUrl).then(() => {
      if (stage) stage.classList.add('is-live');
      puppet.walkStyle = MODES[state.mode].walkStyle;
      puppet.showBones = state.showBones;
      puppet.setBagVisible(state.bag);
      puppet.fitToDisplay();

      // Pre-settle a few frames so the initial stride looks natural immediately
      const inp = currentInput();
      for (let i = 0; i < 12; i++) puppet.update(1 / 60, inp);

      let last = performance.now();
      function tick(now) {
        const rawDt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;

        if (state.visible && !state.paused) {
          const dt = rawDt * state.speedScale;
          const frameInp = currentInput();
          puppet.update(dt, frameInp);

          if (floorMarks && frameInp.walking) {
            const pxPerWorld = Math.min(
              (canvas.clientWidth || 400) / puppet.box.w,
              (canvas.clientHeight || 400) / puppet.box.h
            );
            state.floorX -= frameInp.walkSpeed * frameInp.facing * pxPerWorld * dt;
            floorMarks.style.backgroundPosition = (state.floorX % 96) + 'px 0';
          }
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }).catch((err) => {
      if (badge) badge.textContent = 'The animation could not load.';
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
    document.querySelectorAll('[data-puppet-movement]').forEach(initMovementShowcase);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
