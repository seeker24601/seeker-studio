// Side-by-side comparisons (day and evening, clay model and paintover, silhouette and sprite): drag anywhere on the picture, or use the arrow keys, to move the line.
// A click without dragging still opens the picture under the pointer in full view.
document.querySelectorAll('.art-compare').forEach(compare => {
  const frame = compare.querySelector('.art-frame');
  const range = compare.querySelector('.art-range');
  let start = null;
  let dragged = false;

  const set = value => {
    range.value = value;
    range.setAttribute('aria-valuetext', `${Math.round(range.value)}% ${range.dataset.left}`);
    frame.style.setProperty('--at', `${range.value}%`);
  };
  const at = event => {
    const box = frame.getBoundingClientRect();
    return (event.clientX - box.left) / box.width * 100;
  };

  range.step = 'any';
  range.addEventListener('input', () => set(range.value));
  // A range without steps has no useful arrow keys, so each press moves the line by 5%.
  range.addEventListener('keydown', event => {
    const move = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[event.key];
    if (!move) return;
    event.preventDefault();
    set(Number(range.value) + move);
  });

  frame.addEventListener('dragstart', event => event.preventDefault());
  frame.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    start = event.clientX;
    dragged = false;
  });
  frame.addEventListener('pointermove', event => {
    if (start === null) return;
    if (!dragged && Math.abs(event.clientX - start) < 5) return;
    if (!dragged) {
      dragged = true;
      frame.setPointerCapture(event.pointerId);
    }
    set(at(event));
  });
  const stop = () => { start = null; };
  frame.addEventListener('pointerup', stop);
  frame.addEventListener('pointercancel', stop);
  frame.addEventListener('pointerleave', () => { if (!dragged) stop(); });
  // The click that ends a drag must not open the picture.
  frame.addEventListener('click', event => {
    if (!dragged) return;
    dragged = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  range.hidden = false;
  compare.classList.add('is-ready');
  set(50);
});
document.querySelectorAll('.art-hint').forEach(hint => { hint.hidden = false; });
