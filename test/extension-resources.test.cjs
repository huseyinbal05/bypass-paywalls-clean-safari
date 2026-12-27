const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const extRoot = path.resolve(__dirname, '../Extension');

function collectHtmlFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
      results.push(...collectHtmlFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.html'))
      results.push(full);
  }
  return results;
}

function extractScriptSources(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const sources = [];
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi))
    sources.push(match[1]);
  return sources;
}

test('all local script tags in background.html and options HTML files resolve on disk', () => {
  const htmlFiles = [
    path.join(extRoot, 'background.html'),
    ...collectHtmlFiles(path.join(extRoot, 'options'))
  ];
  for (const htmlFile of htmlFiles) {
    assert.ok(fs.existsSync(htmlFile), `Missing HTML file: ${htmlFile}`);
    for (const src of extractScriptSources(htmlFile)) {
      if (/^https?:\/\//i.test(src))
        continue;
      const resolved = path.resolve(path.dirname(htmlFile), src);
      assert.ok(
        resolved.startsWith(extRoot + path.sep),
        `Script path escapes Extension/: ${src} in ${path.relative(extRoot, htmlFile)}`
      );
      assert.ok(
        fs.existsSync(resolved) && fs.statSync(resolved).isFile(),
        `Missing script target ${src} referenced from ${path.relative(extRoot, htmlFile)}`
      );
    }
  }
});

test('background.html loads Safari helpers before background.js', () => {
  const scripts = extractScriptSources(path.join(extRoot, 'background.html'));
  const bgIndex = scripts.indexOf('background.js');
  assert.notEqual(bgIndex, -1, 'background.html must load background.js');
  for (const helper of [
    'sites.js',
    'lib/safari-rule-translator.js',
    'lib/safari-site-settings.js',
    'lib/safari-dom-sanitizer.js',
    'lib/safari-background-helpers.js'
  ]) {
    const idx = scripts.indexOf(helper);
    assert.notEqual(idx, -1, `background.html must load ${helper}`);
    assert.ok(idx < bgIndex, `${helper} must load before background.js`);
  }
});

test('options.html and options_custom.html load safari-site-settings.js after sites.js', () => {
  for (const [htmlRel, pageScript] of [
    ['options/options.html', 'options.js'],
    ['options/options_custom.html', 'options_custom.js']
  ]) {
    const scripts = extractScriptSources(path.join(extRoot, htmlRel));
    const sitesIdx = scripts.indexOf('../sites.js');
    const settingsIdx = scripts.indexOf('../lib/safari-site-settings.js');
    const pageIdx = scripts.indexOf(pageScript);
    assert.notEqual(sitesIdx, -1, `${htmlRel} must load ../sites.js`);
    assert.notEqual(settingsIdx, -1, `${htmlRel} must load ../lib/safari-site-settings.js`);
    assert.notEqual(pageIdx, -1, `${htmlRel} must load ${pageScript}`);
    assert.ok(sitesIdx < settingsIdx && settingsIdx < pageIdx,
      `${htmlRel} must load safari-site-settings.js after sites.js and before ${pageScript}`);
  }
});

test('background.html initializes siteSettingsReady and installs session rules', async () => {
  const scripts = extractScriptSources(path.join(extRoot, 'background.html'));
  const manifest = JSON.parse(fs.readFileSync(path.join(extRoot, 'manifest.json'), 'utf8'));
  const installedRules = [];
  const registeredScripts = [];
  const browserMock = {
    runtime: {
      getManifest: () => manifest,
      onInstalled: {addListener: () => {}},
      onMessage: {addListener: () => {}},
      getURL: target => target
    },
    storage: {
      local: {
        get: defaults => Promise.resolve({...defaults}),
        set: () => Promise.resolve()
      },
      session: {
        get: () => Promise.resolve({}),
        set: () => Promise.resolve()
      },
      onChanged: {addListener: () => {}}
    },
    tabs: {
      onUpdated: {addListener: () => {}},
      onRemoved: {addListener: () => {}},
      onActivated: {addListener: () => {}},
      query: () => Promise.resolve([])
    },
    declarativeNetRequest: {
      getSessionRules: () => Promise.resolve([]),
      updateSessionRules: ({addRules = []}) => {
        installedRules.push(...addRules);
        return Promise.resolve();
      },
      isRegexSupported: () => Promise.resolve({isSupported: true})
    },
    scripting: {
      getRegisteredContentScripts: () => Promise.resolve([]),
      registerContentScripts: specs => {
        registeredScripts.push(...specs);
        return Promise.resolve();
      },
      unregisterContentScripts: () => Promise.resolve()
    },
    permissions: {contains: () => Promise.resolve(false)},
    cookies: {
      getAll: () => Promise.resolve([]),
      remove: () => Promise.resolve()
    }
  };

  const context = {
    browser: browserMock,
    chrome: browserMock,
    navigator: {userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15'},
    console: {log: () => {}, info: () => {}, warn: () => {}, error: () => {}},
    setTimeout,
    clearTimeout,
    URL,
    TextEncoder,
    TextDecoder,
    AbortSignal,
    crypto: globalThis.crypto,
    fetch: () => Promise.reject(new Error('network disabled in test'))
  };
  context.globalThis = context;
  vm.createContext(context);

  for (const src of scripts) {
    const filePath = path.resolve(extRoot, src);
    vm.runInContext(fs.readFileSync(filePath, 'utf8'), context, {filename: src});
  }

  await vm.runInContext('siteSettingsReady', context);
  assert.ok(context.enabledSites.length > 0, 'expected bundled sites to be enabled on startup');
  assert.ok(installedRules.length > 0, 'expected declarativeNetRequest session rules to be installed on startup');
  assert.ok(Array.isArray(context.set_var_sites) && context.set_var_sites.length > 0,
    'background.js must define non-empty set_var_sites for Safari early-site script helper');
  const earlyDomains = vm.runInContext('getEarlySiteDomains()', context);
  for (const domain of context.set_var_sites) {
    assert.ok(earlyDomains.includes(domain), `getEarlySiteDomains() must include upstream set_var_sites entry ${domain}`);
  }
  assert.equal(registeredScripts.length, 1, 'expected early site script to be registered');
  assert.equal(Object.hasOwn(registeredScripts[0], 'excludeMatches'), false, 'must omit empty excludeMatches for WebKit');
});

test('manifest.json only uses Safari-supported top-level keys and permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(extRoot, 'manifest.json'), 'utf8'));
  const allowedTopLevelKeys = new Set([
    'action',
    'background',
    'content_security_policy',
    'description',
    'homepage_url',
    'host_permissions',
    'icons',
    'manifest_version',
    'name',
    'optional_host_permissions',
    'options_ui',
    'permissions',
    'short_name',
    'version'
  ]);
  const unexpectedKeys = Object.keys(manifest).filter(key => !allowedTopLevelKeys.has(key));
  assert.deepEqual(unexpectedKeys, [], `Unsupported manifest keys for Safari: ${unexpectedKeys.join(', ')}`);

  assert.equal(manifest.background?.page, 'background.html');
  assert.equal(Object.hasOwn(manifest.background ?? {}, 'service_worker'), false,
    'Safari manifest must not declare background.service_worker');
  assert.equal(Object.hasOwn(manifest.options_ui ?? {}, 'open_in_tab'), false,
    'Safari manifest must not declare options_ui.open_in_tab');

  const allowedPermissions = new Set([
    'activeTab',
    'cookies',
    'declarativeNetRequestWithHostAccess',
    'scripting',
    'storage',
    'unlimitedStorage'
  ]);
  const unexpectedPermissions = (manifest.permissions ?? []).filter(perm => !allowedPermissions.has(perm));
  assert.deepEqual(
    unexpectedPermissions,
    [],
    `Unsupported or unreviewed Safari permissions: ${unexpectedPermissions.join(', ')}`
  );
});
