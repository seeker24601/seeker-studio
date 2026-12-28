// Opens the pictures on the Art page in full view. Without JavaScript the links open the image file.
(() => {
  const dialog = document.createElement('dialog');
  if (!dialog.showModal) return;
  dialog.className = 'art-view';
  dialog.setAttribute('aria-label', 'Picture in full view');
  dialog.innerHTML = '<button type="button" class="art-view-close">Close</button><img alt=""><p></p>';
  const [close, picture, caption] = dialog.children;
  document.body.append(dialog);

  // Pixel art opens at the largest whole-number size that fits (see art-pixel.js). When the next size up
  // only just doesn't fit, it is used anyway and loses a thin strip at the sides.
  const fitPixels = () => {
    if (!picture.dataset.px || !dialog.open || !window.pixelSize) return;
    const { ratio, across, down } = window.pixelSize(picture, innerWidth - 24, innerHeight - close.offsetHeight - caption.offsetHeight - 48, false, .2);
    picture.style.cssText = `width:${across / ratio}px;height:${down / ratio}px;max-width:none;max-height:none;image-rendering:pixelated`;
  };
  addEventListener('resize', fitPixels);

  document.addEventListener('click', event => {
    const link = event.target.closest('.art-open');
    // Opening in a new tab or window still works.
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const small = link.querySelector('img');
    picture.src = link.href;
    picture.alt = small.alt;
    const text = link.closest('.cs-pic, .art-slide')?.querySelector('.cs-cap')?.cloneNode(true);
    text?.querySelector('.cs-part')?.remove();
    // In a group such as the icon set or a comparison, the shared caption doesn't say which picture this is.
    caption.textContent = text && !link.closest('.art-icons, .art-compare') ? text.textContent : small.alt;
    if (small.dataset.px) {
      picture.dataset.px = small.dataset.px;
      picture.setAttribute('width', small.getAttribute('width'));
      picture.setAttribute('height', small.getAttribute('height'));
    }
    dialog.showModal();
    fitPixels();
  });

  // Escape closes a dialog by itself, and focus goes back to the picture that opened it.
  dialog.addEventListener('click', event => {
    if (event.target !== picture && event.target !== caption) dialog.close();
  });
  dialog.addEventListener('close', () => {
    for (const name of ['src', 'style', 'width', 'height', 'data-px']) picture.removeAttribute(name);
  });
})();
