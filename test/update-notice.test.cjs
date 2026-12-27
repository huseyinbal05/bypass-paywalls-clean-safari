const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../Extension/options/version.js'), 'utf8');

async function renderNotice(installed, upstream, safariUpdate, navigator = {userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'}) {
  const version = {};
  const notice = {children: [], replaceChildren() { this.children = []; }, append(child) { this.children.push(child); }};
  const browser = {
    runtime: {getManifest: () => ({version: installed})},
    storage: {local: {get: async () => ({safariUpstreamVersion: upstream, safariUpdateVersion: safariUpdate})}}
  };
  const document = {
    currentScript: {id: 'popup'},
    getElementById: id => id === 'version' ? version : notice,
    createElement: () => ({})
  };
  vm.runInNewContext(source, {browser, document, navigator});
  await new Promise(resolve => setImmediate(resolve));
  return notice.children;
}

test('prefers ready Safari repo update over upstream-only notice', async () => {
  const children = await renderNotice('4.5.0.0', '4.5.2.0', '4.5.1.0');
  assert.equal(children.length, 1);
  assert.match(children[0].textContent, /Update available \(v4\.5\.1\.0\)/);
  assert.equal(children[0].href, 'bpc-safari://update');
});

test('distinguishes an upstream release from a Safari update', async () => {
  const children = await renderNotice('4.5.0.0', '4.5.1.0');
  assert.equal(children.length, 1);
  assert.match(children[0].textContent, /Upstream v4\.5\.1\.0 released; Safari update may follow/);
  assert.equal(children[0].href, 'bpc-safari://update');
});

test('hides stale or invalid cached notices', async () => {
  for (const candidate of ['4.4.9.8', '4.5.0', 'not-a-version', '']) {
    assert.equal((await renderNotice('4.5.0.0', candidate)).length, 0);
    assert.equal((await renderNotice('4.5.0.0', '', candidate)).length, 0);
  }
});
