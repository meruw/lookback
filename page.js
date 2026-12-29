// Wakes the page up. Without this file, or when people asked their device for less motion, everything
// can still be read: then the story is a page like any other.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

for (const button of document.querySelectorAll('[data-copy], .code button'))
  button.addEventListener('click', async () => {
    const label = button.querySelector('span') ?? button;
    const code = button.querySelector('code') ?? button.parentElement.querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      label.textContent = 'Copied';
      button.classList.add('done');
    } catch {
      getSelection().selectAllChildren(code);
      label.textContent = 'Selected';
    }
    setTimeout(() => {
      label.textContent = 'Copy';
      button.classList.remove('done');
    }, 2000);
  });

const toc = document.querySelector('.toc');
if (toc) {
  if (matchMedia('(max-width: 900px)').matches) toc.open = false;
  const links = new Map([...toc.querySelectorAll('a')].map(a => [a.hash.slice(1), a]));
  const heads = [...links.keys()].map(id => document.getElementById(id));
  const follow = () => {
    const here = heads.findLast(h => h.getBoundingClientRect().top < innerHeight * 0.3) ?? heads[0];
    for (const [id, a] of links)
      if (id === here.id) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
  };
  addEventListener('scroll', follow, { passive: true });
  follow();
}

const story = document.getElementById('story');
if (story && !calm)
  import('./stack.js').then(({ stack }) => stack(story)).catch(() => document.documentElement.classList.remove('live'));

// The film is only on the website, and not in the repo. A short part of it plays without sound until somebody wants all.
const film = document.querySelector('.film');
if (film) {
  const cinema = document.querySelector('.cinema');
  const player = cinema.querySelector('video');
  const there = await fetch(film.dataset.film, { method: 'HEAD' }).then(
    r => r.ok,
    () => false
  );
  if (!there) film.classList.add('missing');
  else if (!calm && !navigator.connection?.saveData) {
    const part = document.createElement('video');
    Object.assign(part, { muted: true, loop: true, autoplay: true, playsInline: true, src: 'film/preview.mp4' });
    part.addEventListener('playing', () => part.classList.add('on'), { once: true });
    film.querySelector('img').after(part);
  }
  film.addEventListener('click', () => {
    player.src ||= film.dataset.film;
    cinema.showModal();
    void player.play().catch(() => {});
  });
  cinema.addEventListener('close', () => player.pause());
  cinema.addEventListener('click', e => {
    if (e.target === cinema) cinema.close();
  });
}

// Both letters “o” of the name in the footer look at the pointer.
const mark = document.querySelector('.mark');
if (!calm)
  addEventListener(
    'pointermove',
    e => {
      const box = mark.getBoundingClientRect();
      if (box.top > innerHeight) return;
      const [x, y] = [e.clientX - box.left - box.width * 0.2, e.clientY - box.top - box.height * 0.6];
      const far = Math.max(1, Math.hypot(x, y) / (box.width * 0.12));
      mark.style.setProperty('--x', (x / (box.width * 0.12) / far).toFixed(3));
      mark.style.setProperty('--y', (y / (box.width * 0.12) / far).toFixed(3));
    },
    { passive: true }
  );
