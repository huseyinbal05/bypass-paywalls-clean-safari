const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const {runInNewContext} = require('node:vm');

const {normalizeSiteDomain, parseExcludedSites, parseCustomSites, sameSiteSetting} = runInNewContext(
  readFileSync(join(__dirname, '../Extension/lib/safari-site-settings.js'), 'utf8') +
  '\n({normalizeSiteDomain, parseExcludedSites, parseCustomSites, sameSiteSetting})', {URL}
);
const plain = value => JSON.parse(JSON.stringify(value));

test('canonicalizes and deduplicates exclusion domains for WebKit', () => {
  assert.deepEqual(plain(parseExcludedSites(['WWW.Example.test', ' example.test. ', '', 'café.example.test'])),
    ['example.test', 'xn--caf-dma.example.test']);
  assert.throws(() => parseExcludedSites(['valid.test', 'https://example.test/path']), /example\.test\/path/);
});

test('compares saved entries independently of WebKit dictionary key order', () => {
  const saved = {domain: 'bad.example.test/path', headers_custom: {Accept: 'fixture', Referer: 'fixture'}};
  const unchanged = {headers_custom: {Referer: 'fixture', Accept: 'fixture'}, domain: saved.domain};
  assert.equal(sameSiteSetting(saved, unchanged), true);
  assert.equal(sameSiteSetting(saved, {...unchanged, domain: 'valid.example.test'}), false);
});

test('retains supported group markers and identifies malformed custom entries', () => {
  const entries = {
    fixture: {domain: '###_fixture', group: 'café.example.test, ascii.example.test', allow_cookies: 1},
    rejected: {domain: 'example.test', block_regex_general: '['},
  };
  assert.throws(() => parseCustomSites(entries), /rejected/);
  const failures = [];
  const parsed = parseCustomSites(entries, (reason, title) => failures.push(title));
  assert.deepEqual(failures, ['rejected']);
  assert.deepEqual(plain(parsed), {
    fixture: {domain: '###_fixture', group: 'xn--caf-dma.example.test,ascii.example.test', allow_cookies: 1},
  });
});

test('parses the bundled custom site catalog without errors', () => {
  const bundled = JSON.parse(readFileSync(join(__dirname, '../Extension/custom/sites_custom.json'), 'utf8'));
  const failures = [];
  const parsed = parseCustomSites(bundled, reason => failures.push(reason));
  assert.deepEqual(failures, []);
  assert.ok(Object.keys(parsed).length > 0);
});

test('rejects single-label non-group domains, IPv4 addresses, and incomplete add_ext_link rules', () => {
  assert.equal(normalizeSiteDomain('localhost'), 'localhost');
  assert.equal(normalizeSiteDomain('group_example', {allowGroupPlaceholder: true}), 'group_example');
  for (const invalid of ['com', '127.0.0.1', 'group_example'])
    assert.throws(() => normalizeSiteDomain(invalid), /valid domain/i, invalid);
  assert.throws(() => parseExcludedSites(['com']), /valid domain/i);
  assert.throws(() => parseExcludedSites(['127.0.0.1']), /valid domain/i);
  assert.throws(
    () => parseCustomSites({Incomplete: {domain: 'example.test', add_ext_link: 'div.paywall|div.article'}}),
    /external link type/i
  );
});
