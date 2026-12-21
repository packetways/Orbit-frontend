// Screen checks for the web app (지시 19-2): every screen in the two looks, light and dark, phone and computer, against
// a pretend server, and the flows that matter. One line, from the repository root:
//     npm --prefix tests install && npm --prefix tests test          (or: node tests/run.js --quick)
// Needs Node 18+ and Playwright's Chromium (npx playwright install chromium). Nothing reaches a real server: the
// page is served from this folder and every /api/v1 and /media request is answered here (fake job, fake 3D made below).
//
// What fails a screen (the same bars as the reviews so far):
//   overflow   the page is wider than the window
//   errors     a script error, or a console error other than the 404s a screen asks for on purpose
//   small      something to press smaller than 44 x 44 px (the gallery dots may be 24 px wide: WCAG 2.2 minimum)
//   contrast   text under 4.5:1 (3:1 for 24 px, or 18.7 px bold), on a solid ground it can measure
//   glass      a blurred see-through ground (backdrop-filter) on anything that is not a control or a bar
// and the flows: photo -> queued -> running -> result; a similar object with only a photo; a job that is gone; a
// failed job; the community's example mode; the line that says the server is off, gone when it is back.
// Writes tests/results/summary.md and report.json, and screenshots with --shots. Exits 1 if anything failed.
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');

const ROOT = path.resolve(__dirname, '..'); const OUT = path.join(__dirname, 'results');
const QUICK = process.argv.includes('--quick'); const SHOTS = process.argv.includes('--shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

// a small 3D object in the PLY form the server writes: 4,000 gaussians on a ball, so the 3D view has something to show
function fakePly() {
  const n = 4000, props = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${n}\n${props.map(p => `property float ${p}`).join('\n')}\nend_header\n`;
  const body = Buffer.alloc(n * props.length * 4); let o = 0;
  for (let i = 0; i < n; i++) {
    const u = (i + .5) / n, t = Math.acos(1 - 2 * u), f = Math.PI * (1 + Math.sqrt(5)) * i, r = .3;
    for (const v of [r * Math.sin(t) * Math.cos(f), r * Math.sin(t) * Math.sin(f), r * Math.cos(t), 0, 0, 0, 1.2, -.6, -.6, 4, -4.2, -4.2, -4.2, 1, 0, 0, 0]) { body.writeFloatLE(v, o); o += 4; }
  }
  return Buffer.concat([Buffer.from(head), body]);
}
const PLY = fakePly();
const PHOTO = fs.readFileSync(path.join(ROOT, 'app/media/showcase/photo-food-strawberry.jpg'));
const THUMB = fs.readFileSync(path.join(ROOT, 'app/media/showcase/card-fig-alien.jpg'));
const ID = 'p_test';
const RESULT = { job_id: ID, kind: 'photo', status: 'done', result: {
  model: { url: `/media/jobs/${ID}/model.ply`, format: 'ply', bytes: PLY.length, gaussians: 4000 },
  camera: { url: `/media/jobs/${ID}/model_camera.json`, reliable: false }, input_url: `/media/jobs/${ID}/model_input.png`, thumbnail_url: `/media/jobs/${ID}/thumb.jpg`,
  mesh: { faces: 20000, glb: { url: `/media/jobs/${ID}/model.glb`, bytes: 281088 }, stl: { url: `/media/jobs/${ID}/model.stl`, bytes: 1000084, size_mm: [100, 92, 94] } },
  mode: 'fast', config: 'distill2_k10_g131072', seconds: 6.5, wait_s: 0 } };
const SIMILAR = { job_id: ID, items: [['fig-alien', 'alien', .41, true], ['gso-vtech-roll-learn-turtle', 'vtech roll learn turtle', .33, false],
  ['nb-armchair', 'armchair', .12, true], ['gso-whale-whistle-6pcs-set', 'whale whistle 6pcs set', .08, false], ['obj-perfume', 'perfume', .03, true]]
  .map(([f, name, s, has3d]) => ({ id: 'demo:' + f, name, source: 'demo', thumbnail_url: `/media/catalog/${f}/thumb.jpg`,
    model_url: `/media/catalog/${f}/model.ply`, camera_url: `/media/catalog/${f}/model_camera.json`, similarity: s, _3d: has3d })) };

function serve() {
  return new Promise(ok => { const s = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0, '127.0.0.1', () => ok(s)); });
}

// the pretend server: o.down (health does not answer), o.warming, o.hold ('queued' | 'running')
function backend(page, o) {
  let polls = 0;
  page.route('**/api/v1/**', route => {
    const p = new URL(route.request().url()).pathname; const json = (s, b) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/v1/health') return o.down ? route.abort() : json(200, { photo_worker: o.warming ? 'warming_up' : 'ready', queue_length: 0, video_worker: 'disabled' });
    if (p.startsWith('/api/v1/community')) return json(404, { error: { code: 'not_found', message: '없음' } });
    if (p === '/api/v1/jobs/photo') return json(202, { job_id: ID, kind: 'photo', status: 'queued', queue_position: 3 });
    if (p === '/api/v1/jobs/gone') return json(404, { error: { code: 'not_found', message: '작업을 찾지 못했습니다.' } });
    if (p === '/api/v1/jobs/bad') return json(200, { job_id: 'bad', kind: 'photo', status: 'failed', error: { code: 'generate_failed', message: '3D를 만들지 못했습니다.' } });
    if (p === `/api/v1/jobs/${ID}/similar`) return json(200, SIMILAR);
    if (p === `/api/v1/jobs/${ID}`) { polls++;
      if (o.hold === 'queued' || (!o.done && polls < 3)) return json(200, { job_id: ID, kind: 'photo', status: 'queued', queue_position: 3, estimate_s: 21 });
      if (o.hold === 'running' || (!o.done && polls < 5)) return json(200, { job_id: ID, kind: 'photo', status: 'running', stage: 'generate', elapsed_s: 3.1 });
      return json(200, RESULT); }
    return json(404, { error: { code: 'not_found', message: '없음' } });
  });
  page.route(u => /^\/media\//.test(new URL(u).pathname), route => {
    const p = new URL(route.request().url()).pathname; const item = SIMILAR.items.find(i => p.startsWith(`/media/catalog/${i.id.slice(5)}/`));
    if (p.endsWith('.ply') && (p.startsWith('/media/jobs/') || (item && item._3d))) return route.fulfill({ status: 200, body: PLY, contentType: 'application/octet-stream' });
    if (p.endsWith('thumb.jpg')) return route.fulfill({ status: 200, body: THUMB, contentType: 'image/jpeg' });
    if (p.endsWith('model_input.png')) return route.fulfill({ status: 200, body: PHOTO, contentType: 'image/jpeg' });
    return route.fulfill({ status: 404, body: '' });
  });
}

const AUDIT = () => {
  const out = { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small: [], glass: [], contrast: [] };
  const vis = e => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none' && +c.opacity > .05; };
  const name = e => `${e.tagName.toLowerCase()}${e.classList.length ? '.' + [...e.classList].join('.') : ''}`;
  for (const e of document.querySelectorAll('a[href],button,input:not([type=hidden]):not([type=file]),select,textarea,summary,[role=button],[tabindex="0"]')) {
    if (!vis(e) || e.closest('[inert],[aria-hidden=true]')) continue;
    const lab = e.closest('label'); const r = (lab || e).getBoundingClientRect();
    const inline = e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.closest('p,li,dd,small,figcaption');
    if ((r.height < 44 || r.width < 44) && !inline && !(e.closest('.dots') && r.width >= 24 && r.height >= 44))
      out.small.push(`${name(e)} ${Math.round(r.width)}x${Math.round(r.height)} "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 14)}"`);
  }
  const CONTROL = 'header.bar,.bar *,.stepper,.capsule,.sheet-card,.viewer .label,.viewer .chip,.viewer .tools,.viewer .corner-slot *,.chip3d';
  for (const e of document.querySelectorAll('body *')) { if (!vis(e)) continue; const c = getComputedStyle(e); const bf = c.backdropFilter || c.webkitBackdropFilter;
    if (bf && bf !== 'none' && !e.matches(CONTROL)) out.glass.push(name(e)); }
  const rgb = s => { const m = s.match(/[\d.]+/g); return m ? m.map(Number) : null; };
  const lum = ([r, g, b]) => { const f = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const ground = e => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n);
    if (c.backgroundImage !== 'none' && n !== document.body && n !== document.documentElement) return null;
    const v = rgb(c.backgroundColor); if (v && (v[3] === undefined || v[3] >= .95)) return v.slice(0, 3); if (v && v[3] > .05) return null; } return [255, 255, 255]; };
  for (const e of document.querySelectorAll('body *')) {
    if (!vis(e) || e.closest('svg,canvas,img,video,:disabled,[aria-disabled=true]')) continue;
    const text = [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' '); if (!text) continue;
    const c = getComputedStyle(e); const fg = rgb(c.color); const bg = ground(e); if (!fg || !bg) continue;
    let a = fg[3] === undefined ? 1 : fg[3]; for (let n = e; n; n = n.parentElement) a *= +getComputedStyle(n).opacity;
    const mix = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a)); const L1 = lum(mix), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
    const big = parseFloat(c.fontSize) >= 24 || (parseFloat(c.fontSize) >= 18.66 && +c.fontWeight >= 700);
    if (ratio < (big ? 3 : 4.5)) out.contrast.push(`${ratio.toFixed(2)} ${name(e)} "${text.slice(0, 16)}"`);
  }
  for (const k of ['small', 'glass', 'contrast']) out[k] = [...new Set(out[k])];
  return out;
};

(async () => {
  const server = await serve(); const BASE = `http://127.0.0.1:${server.address().port}/app/`;
  fs.mkdirSync(OUT, { recursive: true }); if (SHOTS) fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const screens = []; const flows = []; const flow = (name, ok, detail = '') => flows.push({ name, ok: !!ok, detail });
  const combos = []; for (const look of ['', 'glass']) for (const theme of ['light', 'dark']) for (const [w, h] of [[375, 812], [1440, 900]]) combos.push({ look, theme, w, h });
  const run = QUICK ? combos.filter(c => (c.w === 375 && !c.look && c.theme === 'light') || (c.w === 1440 && c.look && c.theme === 'dark')) : combos;
  for (const { look, theme, w, h } of run) {
    const combo = `${look || 'plain'}-${theme}-${w}`; const q = look ? '?look=glass' : '';
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, hasTouch: w < 800, deviceScaleFactor: 1 });
    let errors = [];
    const open = async (o = {}) => { const p = await ctx.newPage(); backend(p, o);
      p.on('pageerror', e => errors.push(e.message));
      p.on('console', m => { if (m.type() === 'error' && !/status of (404|503)|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 140)); }); return p; };
    const check = async (p, screen, full) => { await p.mouse.move(1, 1); await p.waitForTimeout(300); const a = await p.evaluate(AUDIT);
      screens.push({ combo, screen, ...a, errors: errors.splice(0) }); if (SHOTS) await p.screenshot({ path: path.join(OUT, 'shots', `${combo}-${screen}.png`), fullPage: !!full }); };

    let p = await open();
    await p.goto(BASE + q + '#/'); await p.waitForTimeout(900); await check(p, 'home');
    await p.setInputFiles('input[type=file]:not([capture])', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: PHOTO }); await p.waitForTimeout(500); await check(p, 'picked');
    await p.click('button.primary'); await p.waitForTimeout(600); const queued = await p.locator('.status').innerText().catch(() => ''); await check(p, 'queued');
    await p.waitForTimeout(2200); const running = await p.locator('.status').innerText().catch(() => ''); await check(p, 'running');
    const done = await p.waitForSelector('.result .keep-note', { timeout: 15000 }).then(() => true, () => false); await p.waitForTimeout(2500); await check(p, 'result', true);
    const ready = await p.evaluate(() => !document.querySelector('.viewer .overlay.error-text'));
    const rows = await p.locator('.similar .rank-row').count();
    if (combo === 'plain-light-375') {
      flow('사진 → 대기 → 처리 중 → 결과', /3번째|대기/.test(queued) && /3D 만들기|지난 시간|진행/.test(running) && done, `대기 "${queued.split('\n')[0]}", 결과 ${done}`);
      flow('결과 3D 보기가 뜸', ready); flow('닮은 물체 목록', rows === 5, `${rows}개`);
      flow('GSO 사진 출처 줄', await p.locator('.similar .credit').count() === 1);
    }
    await p.locator('.similar .rank-row').nth(1).click(); await p.waitForTimeout(2500); await p.evaluate(() => scrollTo(0, 0));
    if (combo === 'plain-light-375') flow('3D 없는 닮은 물체 → 사진과 안내', await p.locator('.viewer .photo-only .photo-note').count() === 1 && await p.locator('.similar .photo-badge').count() === 1);
    await check(p, 'similar-photo');
    await p.click('.settings-button'); await p.waitForTimeout(700); await check(p, 'settings'); await p.close();

    p = await open(); await p.goto(BASE + q + '#/job/gone'); await p.waitForTimeout(1200);
    if (combo === 'plain-light-375') flow('없는 작업 → 이유를 말함', /찾지 못했습니다/.test(await p.locator('.progress').innerText())); await check(p, 'gone'); await p.close();
    p = await open(); await p.goto(BASE + q + '#/job/bad'); await p.waitForTimeout(1200);
    if (combo === 'plain-light-375') flow('실패한 작업 → 만들지 못했습니다', /만들지 못했습니다/.test(await p.locator('.progress').innerText())); await check(p, 'failed'); await p.close();

    p = await open({ down: true }); await p.clock.install(); await p.goto(BASE + q + '#/'); await p.waitForTimeout(900);
    const shown = await p.locator('.server-note').count(); await check(p, 'server-down');
    if (combo === 'plain-light-375') { await p.unroute('**/api/v1/**'); backend(p, {}); await p.clock.runFor(10500); await p.waitForTimeout(400);
      flow('서버 꺼짐 줄 → 켜지면 사라짐', shown === 1 && await p.locator('.server-note').count() === 0); }
    await p.close();

    p = await open();
    for (const [screen, hash] of [['community', '#/community'], ['best', '#/community/best'], ['post', '#/community/1'], ['write', '#/community/write'], ['about', '#/about']]) {
      await p.goto(BASE + q + hash); await p.waitForTimeout(1200);
      if (combo === 'plain-light-375' && screen === 'community') flow('커뮤니티 예시 모드(서버에 없으면 예시 글)', await p.locator('.p-community, .community').count() > 0 && /예시/.test(await p.locator('main').innerText()));
      await check(p, screen, true);
    }
    await p.close(); await ctx.close();
  }
  await browser.close(); server.close();

  const bad = s => s.overflow > 0 || s.errors.length || s.small.length || s.contrast.length || s.glass.length;
  const failedScreens = screens.filter(bad); const failedFlows = flows.filter(f => !f.ok);
  const count = k => screens.filter(s => k === 'overflow' ? s.overflow > 0 : s[k].length).length;
  const lines = ['# 화면 점검 결과 (tests/run.js)', '', `${new Date().toISOString().slice(0, 16)} · 화면 ${screens.length}개 (${run.length}가지 모양 × ${screens.length / run.length}개 화면)${QUICK ? ' · --quick' : ''}`, '',
    '| 검사 | 통과 화면 | 걸린 화면 |', '|---|---|---|',
    ...[['넘침 없음', 'overflow'], ['콘솔 오류 없음', 'errors'], ['누르는 곳 44px', 'small'], ['대비 4.5:1', 'contrast'], ['유리는 조작에만', 'glass']]
      .map(([t, k]) => `| ${t} | ${screens.length - count(k)} | ${count(k)} |`),
    '', '| 흐름 | 결과 | 참고 |', '|---|---|---|', ...flows.map(f => `| ${f.name} | ${f.ok ? '통과' : '실패'} | ${f.detail} |`), ''];
  if (failedScreens.length) { lines.push('## 걸린 화면', ''); for (const s of failedScreens) lines.push(`- ${s.combo} ${s.screen}: ${[s.overflow > 0 && 'overflow ' + s.overflow, ...s.errors, ...s.small, ...s.contrast, ...s.glass.map(g => 'glass ' + g)].filter(Boolean).join(' | ')}`); }
  fs.writeFileSync(path.join(OUT, 'summary.md'), lines.join('\n') + '\n'); fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ screens, flows }, null, 1));
  console.log(lines.join('\n'));
  process.exit(failedScreens.length || failedFlows.length ? 1 : 0);
})();
