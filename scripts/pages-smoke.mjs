import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const arg = process.argv[2];
const local = arg === '--local';
assert.ok(arg, 'Pass --local or the published site URL');
const base = local ? new URL('https://example.invalid/Endless-Sk8/') : new URL(arg.endsWith('/') ? arg : arg + '/');
const directory = resolve('dist');

function entryAssets(html) {
  assert.match(html, /<title>Endless Sk8/i, 'Expected the game entry point');
  assert.match(html, /id="game-view"/, 'Game container missing');
  const urls = [];
  for (const tag of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    const src = tag[0].match(/\b(?:src|href)=["']([^"']+)["']/i)?.[1];
    if (src) urls.push(src);
  }
  assert.ok(urls.some(s => /\.js(?:\?|$)/.test(s)), 'Compiled module missing');
  assert.ok(urls.some(s => /\.css(?:\?|$)/.test(s)), 'Compiled stylesheet missing');
  return [...new Set(urls)];
}

async function check() {
  const html = local
    ? await readFile(resolve(directory, 'index.html'), 'utf8')
    : await (async () => {
        const response = await fetch(base, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
        assert.ok(response.ok, `Game entry point returned HTTP ${response.status}`);
        assert.match(response.headers.get('content-type') ?? '', /text\/html/i);
        return response.text();
      })();
  for (const asset of entryAssets(html)) {
    const url = new URL(asset, base);
    assert.equal(url.origin, base.origin, `Unexpected external asset: ${asset}`);
    assert.ok(url.pathname.startsWith(base.pathname), `Asset escapes project path: ${asset}`);
    assert.ok(!url.pathname.includes('/src/'), `Uncompiled source module: ${asset}`);
    if (local) {
      const file = resolve(directory, decodeURIComponent(url.pathname.slice(base.pathname.length)));
      const path = relative(directory, file);
      assert.ok(!isAbsolute(path) && !path.startsWith('..'), `Asset escapes dist: ${asset}`);
      assert.ok((await readFile(file)).length > 0, `Empty asset: ${asset}`);
    } else {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
      assert.ok(response.ok, `${url.pathname} returned HTTP ${response.status}`);
      const type = response.headers.get('content-type') ?? '';
      if (url.pathname.endsWith('.js')) assert.match(type, /javascript|ecmascript/i, `Incorrect JS MIME type: ${type}`);
      if (url.pathname.endsWith('.css')) assert.match(type, /text\/css/i, `Incorrect CSS MIME type: ${type}`);
      assert.ok((await response.arrayBuffer()).byteLength > 0, `Empty asset: ${asset}`);
    }
    console.log('OK', url.pathname);
  }
  console.log(local ? 'Production build is project-path safe.' : `Verified live game: ${base.href}`);
}

if (local) {
  await check();
} else {
  // Pages can take a short time to serve a new artifact globally.
  for (let attempt = 1; ; attempt++) {
    try { await check(); break; }
    catch (error) {
      if (attempt === 12) throw error;
      console.log(`Live check ${attempt}/12: ${error.message}`);
      await delay(5000);
    }
  }
}
