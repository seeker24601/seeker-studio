// The road scene on the Art page. The landscape scrolls past the car in layers that move at different
// speeds, the clouds drift, the wheels turn, and the colours step through the day with the car's
// shadow, as in the game. Starts on any [data-road] element once it is near the screen. Without
// JavaScript the still picture stays.
// scripts/build-road-scene.py cuts the layers, cars and wheel frames from the flat scenes and writes
// them to assets/art/road/ with scene.json. The canvas holds one value per art pixel and everything
// moves in whole pixels; art-pixel.js gives the size at which those pixels stay square on screen.
(() => {
  'use strict';
  const SPEED = 170;         // art pixels a second along the road
  const HOLD = 7, FADE = 3;  // seconds at each time of day, then changing to the next
  const STAGES = 6;          // the change is a palette shift: every colour steps to its next value this many times
  // The car's shadow on the road: how far it lies along the road and how far it reaches towards the
  // viewer, both as a share of the car's height, and how dark it is. Long at dawn and sunset, on
  // opposite sides; short under a high sun; faint by moonlight.
  const SHADOW = {
    dawn: { lean: -1.6, reach: .14, dark: .3 },
    day: { lean: .15, reach: .1, dark: .34 },
    sunset: { lean: 1.6, reach: .14, dark: .3 },
    night: { lean: .4, reach: .1, dark: .16 },
  };

  // Bumps lie at fixed places along the road, about this many art pixels apart. A wheel rides up a
  // pixel as one passes under it, the front wheel first. The body is heavy and sits on springs: its
  // end over that wheel follows a moment later, is up a pixel only briefly, then comes down a pixel
  // below its resting height and stays there longer before it settles. Each end is always a whole
  // pixel up, level or down, so a tilted body holds still between moves. Times are in seconds.
  const BUMPS = 1500;
  const SPRING = { wheelUp: .08, lag: .07, up: .14, level: .06, down: .34 };

  const NAMES = { dawn: 'Dawn.', day: 'Day.', sunset: 'Sunset.', night: 'Night.' };

  const picture = src => new Promise((done, fail) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = fail;
    image.src = src;
  });

  async function start(root) {
    const base = root.dataset.road;
    const stage = root.querySelector('.road-stage');
    const canvas = stage.querySelector('canvas');
    const caption = root.querySelector('.cs-cap');
    const scene = await (await fetch(`${base}scene.json`)).json();
    const [skies, cloudSheet, cars, ...strips] = await Promise.all(
      ['skies', 'clouds', 'cars', ...scene.layers.map(layer => layer.name)].map(name => picture(`${base}${name}.webp`)));
    const { width, height, skyRows, times, clouds } = scene;
    const ctx = canvas.getContext('2d');
    const work = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
    const state = {
      car: 'pickup',
      paused: matchMedia('(prefers-reduced-motion: reduce)').matches,
      seen: true,
      clock: (HOLD + FADE) * times.indexOf('day'),   // seconds; starts by day, like the still picture
      road: 0,                                       // art pixels travelled
    };

    // Each time of day lays one colour over the landscape at one strength, and over the car at a lower
    // one. Between two times the wash is the mix that fading one picture into the other would give.
    const wash = (from, to, fade, part) => {
      const a = from[part] * (1 - fade), b = to[part] * fade, strength = a + b;
      const colour = from.colour.map((value, i) => strength ? Math.round((value * a + to.colour[i] * b) / strength) : 0);
      return `rgba(${colour},${strength.toFixed(3)})`;
    };
    const washed = (colour, draw) => {
      work.globalCompositeOperation = 'source-over';
      work.clearRect(0, 0, width, height);
      draw();
      work.globalCompositeOperation = 'source-atop';
      work.fillStyle = colour;
      work.fillRect(0, 0, width, height);
      ctx.drawImage(work.canvas, 0, 0);
    };
    const strip = (layer, image) => {
      const shift = Math.floor(state.road * layer.speed) % layer.width;
      for (let x = -shift; x < width; x += layer.width) work.drawImage(image, x, layer.y);
    };
    // The body, each wheel's frame for how far the road has turned it, then the bodywork that stands
    // in front of the wheels. `lift` raises each wheel and `ends` raises the body at each axle. A body
    // higher at one end than the other is drawn in upright slices, each a whole pixel up or down.
    const carOn = (c, car, x, y, turn, lift = [0, 0], ends = [0, 0]) => {
      const size = car.wheelSize, [rear, front] = car.wheels.map(([wx]) => wx + size / 2);
      const rise = column => Math.round(ends[0] + (ends[1] - ends[0]) * (column - rear) / (front - rear));
      const slices = [];
      for (let from = 0, to = 1; to <= car.width; to++) {
        if (to === car.width || rise(to) !== rise(from)) { slices.push([from, to - from, rise(from)]); from = to; }
      }
      const piece = sheetY => slices.forEach(([from, wide, up]) =>
        c.drawImage(cars, from, sheetY, wide, car.height, x + from, y - up, wide, car.height));
      piece(car.sheetY);
      car.wheels.forEach(([wx, wy], i) => c.drawImage(cars, turn * size, car.wheelSheetY + i * size, size, size,
        x + wx, y + wy - lift[i], size, size));
      piece(car.overSheetY);
    };
    // Seconds since the last bump passed under a point `ahead` art pixels along the picture.
    const sinceBump = ahead => {
      const at = state.road + ahead;
      for (let k = Math.floor(at / BUMPS); ; k--) {
        const bump = k * BUMPS + (k * 2654435761 >>> 0) % (BUMPS * .6);
        if (bump <= at) return (at - bump) / SPEED;
      }
    };
    // How high the body's end over a wheel stands, this long after that wheel met a bump.
    const push = since => {
      const { lag, up, level, down } = SPRING;
      return since < lag ? 0 : since < lag + up ? 1 : since < lag + up + level ? 0 : since < lag + up + level + down ? -1 : 0;
    };
    const drawCar = () => {
      const car = scene.cars[state.car];
      const since = car.wheels.map(([wx]) => sinceBump(car.x + wx + car.wheelSize / 2));
      const turn = Math.floor(state.road / car.tyre / (2 * Math.PI) * car.frames) % car.frames;
      carOn(work, car, car.x, car.y, turn, since.map(time => time < SPRING.wheelUp ? 1 : 0), since.map(push));
    };
    // Each car's outline in black, to cast as its shadow.
    const outlines = Object.fromEntries(Object.entries(scene.cars).map(([name, car]) => {
      const c = Object.assign(document.createElement('canvas'), { width: car.width, height: car.height }).getContext('2d');
      carOn(c, car, 0, 0, 0);
      c.globalCompositeOperation = 'source-in';
      c.fillRect(0, 0, car.width, car.height);
      return [name, c.canvas];
    }));
    // The outline laid flat on the ground from the line the tyres stand on: flipped, squashed to its
    // reach and slanted by its lean. It only darkens ground that is already drawn.
    const drawShadow = (from, to, fade) => {
      const car = scene.cars[state.car];
      const mix = part => from[part] * (1 - fade) + to[part] * fade;
      const lean = mix('lean'), reach = mix('reach');
      work.save();
      work.imageSmoothingEnabled = false;
      work.globalCompositeOperation = 'source-atop';
      work.globalAlpha = mix('dark');
      work.setTransform(1, 0, -lean, -reach, car.x + lean * car.height, car.y + car.height + reach * car.height);
      work.drawImage(outlines[state.car], 0, 0);
      work.restore();
    };

    const draw = () => {
      const span = HOLD + FADE, at = state.clock % (span * times.length);
      const now = Math.floor(at / span), next = (now + 1) % times.length;
      // Whole stages only, so every colour in the picture changes at the same moments.
      const fade = Math.min(STAGES, Math.floor(Math.max(0, (at - now * span - HOLD) / FADE) * (STAGES + 1))) / STAGES;
      const drift = Math.floor(state.road * clouds.speed) % clouds.width;
      for (const [time, share] of [[now, 1], [next, fade]]) {
        ctx.globalAlpha = share;
        ctx.drawImage(skies, 0, time * skyRows, width, skyRows, 0, 0, width, skyRows);
      }
      for (const [time, share] of [[now, 1], [next, fade]]) {
        ctx.globalAlpha = share;
        for (let x = -drift; x < width; x += clouds.width) {
          ctx.drawImage(cloudSheet, 0, time * clouds.height, clouds.width, clouds.height, x, clouds.y, clouds.width, clouds.height);
        }
      }
      ctx.globalAlpha = 1;
      const from = scene.wash[times[now]], to = scene.wash[times[next]];
      const ground = wash(from, to, fade, 'ground');
      washed(ground, () => {
        scene.layers.forEach((layer, i) => layer.front || strip(layer, strips[i]));
        drawShadow(SHADOW[times[now]], SHADOW[times[next]], fade);
      });
      washed(wash(from, to, fade, 'car'), drawCar);
      washed(ground, () => scene.layers.forEach((layer, i) => layer.front && strip(layer, strips[i])));
      const name = NAMES[times[fade < .5 ? now : next]];
      if (caption && caption.textContent !== name) caption.textContent = name;
    };

    const fit = () => {
      const { ratio, across, down } = window.pixelSize(canvas, stage.clientWidth, stage.clientHeight, true);
      canvas.style.width = `${across / ratio}px`;
      canvas.style.height = `${down / ratio}px`;
      canvas.style.left = `${Math.round((stage.clientWidth * ratio - across) / 2) / ratio}px`;
      canvas.style.top = `${Math.round((stage.clientHeight * ratio - down) / 2) / ratio}px`;
    };

    const sync = () => {
      root.querySelectorAll('[data-car]').forEach(button =>
        button.setAttribute('aria-pressed', String(button.dataset.car === state.car)));
      const pause = root.querySelector('[data-action="pause"]');
      pause.setAttribute('aria-pressed', String(state.paused));
      pause.textContent = state.paused ? 'Play' : 'Pause';
    };
    root.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.car) state.car = button.dataset.car;
      if (button.dataset.action === 'pause') state.paused = !state.paused;
      sync();
      draw();
    });

    new ResizeObserver(fit).observe(stage);
    addEventListener('resize', fit);
    new IntersectionObserver(entries => { state.seen = entries[0].isIntersecting; }).observe(stage);
    fit();
    sync();
    draw();
    canvas.hidden = false;
    stage.classList.add('is-live');
    root.classList.add('is-ready');

    let last = performance.now();
    const tick = time => {
      const step = Math.min(.05, Math.max(0, (time - last) / 1000));
      last = time;
      if (state.seen && !state.paused) {
        state.clock += step;
        state.road += SPEED * step;
        draw();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  if (!window.pixelSize || !('IntersectionObserver' in window) || !('ResizeObserver' in window)) return;
  const near = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    near.unobserve(entry.target);
    start(entry.target).catch(error => console.error(error));
  }), { rootMargin: '100% 0px' });
  document.querySelectorAll('[data-road]').forEach(root => near.observe(root));
})();
