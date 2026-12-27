export async function reveal(title) {
  const splash = title.closest('#splash');
  const text = title.textContent;
  const font = '11px "Departure Mono"';
  await document.fonts.load(font, text);
  if (splash.disabled || splash.classList.contains('hidden')) return;

  // Sample the actual typeface at its native 7 × 11 grid. Only lit pixels
  // participate, so there are no partial strokes between the squares.
  const canvas = document.createElement('canvas');
  canvas.width = text.length * 7;
  canvas.height = 11;
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  ctx.fillText(text, 0, 9);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  // Three samples per cell give a 25-unit advance including the title's
  // 0.12em tracking. One sprite lets the browser step through the reveal.
  const frames = 32;
  canvas.width = text.length * 25;
  canvas.height = frames * 33;
  ctx.fillStyle = getComputedStyle(title).color;
  for (let i = 0; i < pixels.length / 4; i++) {
    if (pixels[i * 4 + 3] < 128) continue;
    const column = i % (text.length * 7);
    const x = Math.floor(column / 7) * 25 + (column % 7) * 3;
    const y = Math.floor(i / (text.length * 7)) * 3 + 1;
    // Keep the last two steps complete before returning to live text.
    const start = Math.floor(Math.random() * (frames - 2));
    for (let frame = start; frame < frames; frame++) {
      ctx.fillRect(x, frame * 33 + y, 3, 3);
    }
  }

  const sprite = {
    color: 'transparent',
    backgroundImage: `url("${canvas.toDataURL()}")`,
    backgroundSize: `100% ${frames * 100}%`,
  };
  const animation = title.animate([
    { ...sprite, backgroundPosition: '0% 0%' },
    { ...sprite, backgroundPosition: '0% 100%' },
  ], { duration: 1250, easing: `steps(${frames - 1}, end)` });
  const skip = () => animation.cancel();
  splash.addEventListener('click', skip, { once: true });
  animation.onfinish = () => splash.removeEventListener('click', skip);
}
