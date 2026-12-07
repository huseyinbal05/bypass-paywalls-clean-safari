const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('Extension/options/version.js', 'utf8');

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

test('uses GitHub Releases link on iOS and iPadOS', async () => {
  const iphone = await renderNotice('4.5.0.0', '', '4.5.1.0', {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'});
  assert.equal(iphone.length, 1);
  assert.equal(iphone[0].href, 'https://github.com/huseyinbal05/bypass-paywalls-clean-safari/releases');
  assert.equal(iphone[0].target, '_blank');
  assert.equal(iphone[0].rel, 'noopener noreferrer');

  const ipadDesktopMode = await renderNotice('4.5.0.0', '4.5.1.0', '', {platform: 'MacIntel', maxTouchPoints: 5});
  assert.equal(ipadDesktopMode.length, 1);
  assert.equal(ipadDesktopMode[0].href, 'https://github.com/huseyinbal05/bypass-paywalls-clean-safari/releases');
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
