// Pixel art is only sharp when every art pixel covers a whole number of screen pixels.
// This sizes each picture that way: "cover" trims the edges to fill the frame, "contain" leaves a margin.
// Without JavaScript the pictures scale to fit like any other.
(() => {
  const size = (image, width, height, cover, slack = .02) => {
    const ratio = window.devicePixelRatio || 1;
    const across = Number(image.dataset.px);
    const down = across * image.getAttribute('height') / image.getAttribute('width');
    const fits = [width * ratio / across, height * ratio / down];
    // The small margin keeps rounding in the layout from adding a whole step.
    const scale = Math.max(1, cover ? Math.ceil(Math.max(...fits) - .02) : Math.floor(Math.min(...fits) + slack));
    return { ratio, across: across * scale, down: down * scale };
  };

  const fit = (image, frame) => {
    const { ratio, across, down } = size(image, frame.clientWidth, frame.clientHeight, image.dataset.fit === 'cover');
    image.style.width = `${across / ratio}px`;
    image.style.height = `${down / ratio}px`;
    image.style.left = `${Math.round((frame.clientWidth * ratio - across) / 2) / ratio}px`;
    image.style.top = `${Math.round((frame.clientHeight * ratio - down) / 2) / ratio}px`;
  };

  const frames = new Map();
  const observer = new ResizeObserver(entries => entries.forEach(entry => fit(frames.get(entry.target), entry.target)));
  document.querySelectorAll('img[data-px]').forEach(image => {
    const frame = image.parentElement;
    if (!frame.matches('.art-index-pic')) frame.style.aspectRatio = `${image.getAttribute('width')} / ${image.getAttribute('height')}`;
    frame.classList.add('is-pixel');
    frames.set(frame, image);
    fit(image, frame);
    observer.observe(frame);
  });
  // Zooming the page changes the size of a screen pixel without always resizing the frame.
  addEventListener('resize', () => frames.forEach(fit));

  // Used by the full view.
  window.pixelSize = size;
})();
