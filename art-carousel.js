// Picture carousels: one picture at a time, with arrows, thumbnails, swipes and arrow keys. They loop at both ends.
// In a carousel of day and evening comparisons, dragging moves the line, so swiping doesn't change the picture.
document.querySelectorAll('.art-gallery').forEach(gallery => {
  const track = gallery.querySelector('.art-track');
  const slides = [...track.children];
  const thumbs = gallery.querySelector('.art-thumbs');
  const position = gallery.querySelector('.art-position');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const timing = { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' };
  let current = 0;
  let running = [];

  const wrap = index => (index + slides.length) % slides.length;
  const caption = slide => slide.querySelector('.cs-cap').lastChild.textContent;

  const buttons = slides.map((slide, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', caption(slide));
    const image = new Image(300, 200);
    image.alt = '';
    image.loading = 'lazy';
    image.src = slide.dataset.thumb;
    button.append(image);
    button.addEventListener('click', () => show(index, Math.sign(index - current)));
    return button;
  });
  thumbs.append(...buttons);

  // A picture that failed, for example when the connection dropped, is asked for again when it comes up.
  function load(image) {
    image.loading = 'eager';
    if (image.complete && !image.naturalWidth) image.src = image.getAttribute('src');
  }

  function mark() {
    buttons.forEach((button, index) => button.setAttribute('aria-current', String(index === current)));
    // Load the neighbours early, so the next picture is there when it slides in.
    for (const index of [current, wrap(current + 1), wrap(current - 1)]) slides[index].querySelectorAll('img').forEach(load);
  }

  function show(index, direction) {
    if (index === current) return;
    // A quick second click ends the first move at once.
    running.forEach(animation => animation.cancel());
    const from = slides[current];
    const to = slides[index];
    const focused = from.contains(document.activeElement);
    current = index;
    slides.forEach(slide => { slide.hidden = slide !== from && slide !== to; });
    mark();
    position.textContent = `${current + 1} of ${slides.length}: ${caption(to)}`;
    if (focused) (to.querySelector('.art-range') || to.querySelector('a')).focus({ preventScroll: true });
    if (reducedMotion.matches) {
      from.hidden = true;
      return;
    }
    const leaving = from.animate([{ transform: 'none' }, { transform: `translateX(${-100 * direction}%)` }], { ...timing, fill: 'forwards' });
    const arriving = to.animate([{ transform: `translateX(${100 * direction}%)` }, { transform: 'none' }], timing);
    running = [leaving, arriving];
    // The old picture stays outside the frame until it is hidden, so it can't flash over the new one.
    leaving.onfinish = () => {
      from.hidden = true;
      leaving.cancel();
    };
  }

  const step = direction => show(wrap(current + direction), direction);
  gallery.querySelector('.art-prev').addEventListener('click', () => step(-1));
  gallery.querySelector('.art-next').addEventListener('click', () => step(1));
  gallery.addEventListener('keydown', event => {
    // A comparison's own arrow keys move its line.
    if (event.defaultPrevented) return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    step(event.key === 'ArrowRight' ? 1 : -1);
  });

  let start = null;
  track.addEventListener('touchstart', event => {
    start = event.touches.length === 1 && !event.target.closest('.art-compare') ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  }, { passive: true });
  track.addEventListener('touchend', event => {
    if (!start) return;
    const x = event.changedTouches[0].clientX - start.x;
    const y = event.changedTouches[0].clientY - start.y;
    start = null;
    if (Math.abs(x) > 40 && Math.abs(x) > Math.abs(y) * 1.5) step(x < 0 ? 1 : -1);
  });

  slides.forEach((slide, index) => { slide.hidden = index !== 0; });
  gallery.classList.add('is-ready');
  gallery.querySelector('.art-arrows').hidden = false;
  thumbs.hidden = false;
  mark();
  // Try the picture on show again once the connection is back.
  addEventListener('online', mark);
});
