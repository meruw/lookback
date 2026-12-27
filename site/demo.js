// The buttons above the demo open a certain version or comparison in it. The history reads that from its address.
const frame = document.getElementById('history');
const buttons = [...document.querySelectorAll('[data-to]')];
const mark = () => {
  const now = frame.contentWindow.location.hash.slice(1);
  for (const b of buttons) b.setAttribute('aria-pressed', b.dataset.to === now);
};
for (const b of buttons)
  b.addEventListener('click', () => {
    const at = frame.contentWindow.location;
    at.replace(`${at.pathname}#${b.dataset.to}`);
    mark();
  });
frame.addEventListener('load', () => {
  mark();
  // People also move around in the history itself.
  setInterval(mark, 500);
});
