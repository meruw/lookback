// Buttons that nobody finished, next to buttons that only look like it. A false alarm is worse than a
// button that was missed.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { Camera } from '../src/capture.ts';
import { tell } from '../src/checkup.ts';

const page = (body: string, script = '') =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Courts by the river</title><link rel="icon" href="/icon.svg"><style>body{font:18px Arial;margin:20px}button{min-width:90px;height:40px}button:hover{background:#cde}button:focus{outline:3px solid blue}</style><h1>Book a court</h1>${body}<p id="out"></p><script>const $=s=>document.querySelector(s),on=(s,f,t='click')=>$(s).addEventListener(t,f);${script}</script>`;
/** What React leaves on the page: its own marks, and nothing that could be heard. */
const react = `const root=$('#root');root.__reactContainer$x={};root.addEventListener('click',e=>{for(let n=e.target;n&&n!==root;n=n.parentElement)n.__reactProps$x?.onClick?.(e)});const say=()=>{$('#out').textContent='Done'};
  $('#a').__reactProps$x={onClick:()=>{}};$('#b').__reactProps$x={onClick:say};$('#c').__reactProps$x={onClick:()=>console.log('later (maybe)')};$('#d').__reactProps$x={};$('#e').__reactProps$x={onClick:e=>{e.preventDefault()}};$('#f').__reactProps$x={onClick:e=>{const x=1;}};`;
const pages: Record<string, string> = {
  plain: page(
    '<button id="a">Export</button><button id="b">Book</button><button id="c">Share</button><button disabled>Later</button><button id="d" aria-pressed="true">All courts</button><label><button>Inside</button></label><button type="reset">Clear</button><button popovertarget="p">Help</button><div id="p" popover>Text</div>',
    `on('#b',()=>{$('#out').textContent='Booked'});on('#c',()=>{/* TODO: share it */console.log('share');});`
  ),
  silent: page(
    '<button id="a">Copy</button><button id="b">Save</button><button id="c">Listen</button><button id="d">Next</button><button id="e">Ask</button><button id="f">Send</button>',
    `document.addEventListener('click',e=>{const t=e.target.id;if(t==='a')navigator.clipboard.writeText('x').catch(()=>{});if(t==='b')localStorage.setItem('x',1);if(t==='c')new Audio('data:audio/wav;base64,UklGRg==').play().catch(()=>{});});on('#d',()=>{if(window.never)alert(1)});on('#e',()=>alert('Sure?'));on('#f',()=>fetch('/nothing'));`
  ),
  links: page(
    '<a href="/">Courts</a> <a href="#">Terms</a> <a href="javascript:void(0)">Privacy</a> <a href="#">Back to top</a> <a href="#" id="m">Open the plan</a> <a href="#out">Below</a> <a href="/about">About</a> <a href="#">By the river</a>',
    `on('#m',e=>{e.preventDefault();$('#out').textContent='The plan'});`
  ),
  both: page(
    '<a href="/">Courts</a> <button>Export</button> <a href="#">Terms</a> <form><input placeholder="Your mail" type="email"> <button>Subscribe</button></form>'
  ),
  form: page('<form><input placeholder="Your mail" type="email" required> <button>Subscribe</button></form>'),
  sent: page(
    '<form><input placeholder="Your mail"> <button>Subscribe</button></form>',
    `on('form',e=>{e.preventDefault();$('#out').textContent='Thanks'},'submit');`
  ),
  service: page(
    '<form action="https://forms.example.com/1" method="post"><input name="mail"> <button>Subscribe</button></form><form data-netlify="true"><input name="mail"> <button>Join</button></form>'
  ),
  search: page(
    '<form><input name="q" placeholder="Words"> <button>Search</button></form>',
    `const q=new URLSearchParams(location.search);if(q.has('q'))$('#out').textContent='Nothing found';`
  ),
  react: page(
    '<div id="root"><button id="a">Export</button><button id="b">Book</button><button id="c">Share</button><button id="d">Print</button><button id="e">Mail</button><button id="f">Odd</button></div>',
    react
  ),
  vue: page(
    '<div id="root"><button id="a">Export</button><button id="b">Book</button></div>',
    `$('#root').__vue_app__={};for(const [s,f] of [['#a',()=>{}],['#b',()=>{$('#out').textContent='Done'}]]){const i=e=>i.value(e);i.value=f;on(s,i);}`
  ),
  menu: page(
    '<div class="menu"><button>Courts</button><ul><li>One</li><li>Two</li></ul></div><button class="text-current">Export</button>',
    ''
  ).replace('</style>', '.menu ul{display:none}.menu:focus-within ul{display:block}</style>'),
  far: page(
    '<div style="height:1500px"></div><button id="a">Export</button><button id="b">Book</button>',
    `on('#b',()=>{$('#out').textContent='Booked'});`
  ),
  many: page(
    Array.from({ length: 30 }, (_, i) => `<button>Way ${i}</button>`).join(' '),
    `document.addEventListener('click',e=>{$('#out').textContent+=e.target.textContent});`
  )
};
let server: Server, camera: Camera;
before(async () => {
  server = createServer((q, r) => {
    const text = pages[q.url!.slice(1).split('?')[0]!];
    return text
      ? r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(text)
      : r.writeHead(q.url === '/about' || q.url === '/' ? 200 : 404).end();
  });
  await new Promise<void>(done => {
    server.listen(0, '127.0.0.1', done);
  });
  camera = await Camera.open('en-US');
});
after(async () => {
  await camera?.close();
  server?.close();
});
async function idle(name: string, screen: 'computer' | 'phone' = 'computer'): Promise<string[]> {
  const { page } = await camera.shoot(
    `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`,
    '2026-11-01T10:00:00Z',
    { screen }
  );
  return page.problems.filter(p => /^(dead|nowhere|form)$/.test(p.kind)).map(p => tell(p, page));
}
/** Things that work, or that nobody can be sure about, and that a careless look takes for idle. */
const working: Record<string, string> = {
  hover: page(
    '<div class="menu"><button>Courts</button><ul><li>One</li></ul></div><a href="/">Courts</a><div class="menu"><a href="#">Services</a><ul><li>Two</li></ul></div>',
    ''
  ).replace('</style>', '.menu ul{display:none}.menu:hover ul{display:block}</style>'),
  noData: page(
    '<button id="b">Book</button>',
    "fetch('https://api.example.com/x').then(r=>r.json()).then(()=>on('#b',()=>{$('#out').textContent='Booked'}));"
  ),
  noScript: page('<script src="/gone.js"></script><button>Book</button>'),
  whole: page(
    '<input id="v"><button id="b" class="add">Add</button>',
    "document.addEventListener('click',e=>{if(!e.target.matches('.add'))return;const v=$('#v').value;if(!v)return;$('#out').textContent=v});"
  ),
  touch: page(
    '<button id="b">Left</button><button onpointerdown="go()">Right</button><button id="c">Zoom</button>',
    "on('#b',()=>{$('#out').textContent='Left'},'touchstart');on('#c',()=>{$('#out').textContent='Zoom'},'dblclick');function go(){$('#out').textContent='Right'}"
  ),
  off: page(
    '<a href="/">Courts</a><ul><li class="disabled"><a href="#">Previous</a></li></ul><button style="pointer-events:none">Coming soon</button><button draggable="true">Sort</button>'
  ),
  reads: page(
    '<form><input name="q" placeholder="Words"> <button>Search</button></form>',
    "const q=new URLSearchParams(location.search).get('q');if(q)console.log(q);"
  ),
  late: page('<button id="b">Book</button>', "setTimeout(()=>on('#b',()=>{$('#out').textContent='Booked'}),11000);")
};
Object.assign(pages, working);
const dead = (...names: string[]) => names.map(n => `Button “${n}” does nothing when people press it`);

test('a button that nobody listens to does nothing, and neither does one that only waits to be written', async () => {
  assert.deepEqual(await idle('plain'), dead('Export', 'Share'));
  assert.deepEqual(await idle('plain', 'phone'), dead('Export', 'Share'));
});
test('what a button does may be nothing that can be seen', async () => {
  assert.deepEqual(await idle('silent'), []);
});
test('a link to nowhere is told, but the way to the top is none', async () => {
  assert.deepEqual(await idle('links'), ['Link “Terms” leads nowhere', 'Link “Privacy” leads nowhere']);
});
test('a form that nobody reads is told, and one that somebody reads is not', async () => {
  assert.deepEqual(await idle('form'), [
    'What people write goes nowhere. Button “Subscribe” only loads the page again'
  ]);
  assert.deepEqual(
    await idle('both'),
    [
      ...dead('Export'),
      'Link “Terms” leads nowhere',
      'What people write goes nowhere. Button “Subscribe” only loads the page again'
    ],
    'one does not hide the others'
  );
  for (const name of ['sent', 'service', 'search']) assert.deepEqual(await idle(name), [], name);
});
test('frameworks keep what a button does in places of their own', async () => {
  assert.deepEqual(await idle('react'), dead('Export', 'Share', 'Print', 'Mail'));
  assert.deepEqual(await idle('vue'), dead('Export'));
});
test('a menu that only a style opens is no dead button', async () => {
  assert.deepEqual(await idle('menu'), dead('Export'));
});
test('what works, or what nobody can be sure about, is left alone', async () => {
  for (const name of Object.keys(working)) assert.deepEqual(await idle(name), [], name);
  for (const name of ['hover', 'noData', 'whole', 'touch'])
    assert.deepEqual(await idle(name, 'phone'), [], `${name} on a phone`);
});
test('nobody outside hears that a button was pressed', async () => {
  const asked: string[] = [],
    other = createServer((q, r) => {
      asked.push(q.url!);
      r.end();
    });
  await new Promise<void>(done => {
    other.listen(0, '127.0.0.1', done);
  });
  try {
    pages.like = page(
      '<button id="b">Like</button><a href="/">Courts</a> <a href="#">Terms</a>',
      `document.addEventListener('click',()=>{});on('#b',()=>{});document.addEventListener('mousemove',()=>{new Image().src='http://127.0.0.1:${(other.address() as AddressInfo).port}/like'});`
    );
    await idle('like');
    assert.deepEqual(asked, []);
  } finally {
    other.close();
  }
});
test('it finds them below the first screen, and gives up where the whole page listens', async () => {
  assert.deepEqual(await idle('far'), dead('Export'));
  assert.deepEqual(await idle('many'), []);
});
