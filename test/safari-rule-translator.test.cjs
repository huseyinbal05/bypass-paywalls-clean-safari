const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const {runInNewContext} = require('node:vm');

const translator = runInNewContext(
  readFileSync(join(__dirname, '../Extension/lib/safari-rule-translator.js'), 'utf8') +
  '\n({rewriteSafariRegex, prepareSafariSessionRules, safariSourceRuleId, filterSafariRequestHeaderRules})'
);
const {rewriteSafariRegex, prepareSafariSessionRules, safariSourceRuleId, filterSafariRequestHeaderRules} = translator;
const plain = value => JSON.parse(JSON.stringify(value));

test('expands nested alternatives while retaining URL anchors and scope', () => {
  const regex = String.raw`^https://cdn\.example\.test/(alpha|(?:beta|gamma))/(v1|v2)\.js$`;
  const equivalents = rewriteSafariRegex(regex);
  assert.equal(equivalents.length, 6);
  const original = new RegExp(regex, 'i');
  const rewritten = equivalents.map(pattern => new RegExp(pattern, 'i'));
  for (const host of ['cdn.example.test', 'www.example.test', 'cdn.example.test.other.test']) {
    for (const file of ['alpha/v1.js', 'BETA/v2.JS', 'gamma/v1.js', 'gamma/v3.js', 'beta/v2.js/suffix']) {
      const url = 'https://' + host + '/' + file;
      assert.equal(rewritten.some(pattern => pattern.test(url)), original.test(url), url);
    }
  }
});

test('keeps escaped pipes and character-class pipes literal', () => {
  const regex = String.raw`^x\|([a|b]|c[\]])$`;
  assert.deepEqual(plain(rewriteSafariRegex(regex)), [
    String.raw`^x\|([a|b])$`, String.raw`^x\|(c[\]])$`
  ]);
});

test('leaves quantified alternatives, backreferences, assertions, and ambiguous patterns unavailable', () => {
  for (const pattern of [
    '(a|b)+',
    '(?:a|b){2}',
    String.raw`(a|b)\1`,
    '(?=a|b)c',
    'a|',
    '(a|b',
    '(a|b|c)(d|e|f)(g|h|i)',
  ])
    assert.equal(rewriteSafariRegex(pattern).length, 0, pattern);
});

test('replaces shorthand classes and bounded repetitions with equivalent matches', () => {
  const cases = [
    [String.raw`^[-\w]+/\d{4}$`, ['A-_9/2026', 'Café/2026', 'A/123', 'A/12345', 'A/abcd']],
    [String.raw`^(\w+-){3,}$`, ['a-B-c-', 'a-b-c-d-', 'A-b-', 'a-b-c', 'a-b-c-!']],
    [String.raw`^[a-z]{1}\d{2,3}?/[\w-]+$`, ['a12/_word-', 'a123/z', 'a1/x', 'a1234/x', 'aa12/x']],
    [String.raw`^\\d\d{2}$`, [String.raw`\d12`, String.raw`\ddd`, 'd12', '123']],
  ];
  for (const [source, urls] of cases) {
    const original = new RegExp(source, 'i');
    const candidates = rewriteSafariRegex(source);
    assert.equal(candidates.length, 1, source);
    const rewritten = new RegExp(candidates[0], 'i');
    for (const url of urls)
      assert.equal(rewritten.test(url), original.test(url), url);
  }
});

test('places a right anchor at the end of a split top-level branch', () => {
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`(file\.js$|/assets/)`)), [
    String.raw`file\.js$`, '/assets/'
  ]);
});

test('unwraps edge-anchored groups and expands mixed character classes and zero-min repetitions', () => {
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`^https://example\.test/(a\.js$|b\.js$)`)), [
    String.raw`^https://example\.test/a\.js$`,
    String.raw`^https://example\.test/b\.js$`,
  ]);
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`(^https://a\.test|^https://b\.test)/paywall\.js`)), [
    String.raw`^https://a\.test/paywall\.js`,
    String.raw`^https://b\.test/paywall\.js`,
  ]);
  const cases = [
    [String.raw`^[\w.-]+/[\da-f]{0,3}/[^\d-]{0,}$`, ['a.b-c/1f/xy', 'a_b//', 'a_b/1234/xy', 'a_b/1f/9']],
  ];
  for (const [source, urls] of cases) {
    const original = new RegExp(source, 'i');
    const candidates = rewriteSafariRegex(source);
    assert.equal(candidates.length, 1, source);
    const rewritten = new RegExp(candidates[0], 'i');
    for (const url of urls)
      assert.equal(rewritten.test(url), original.test(url), url);
  }
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`[a-\d]`)), []);
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`[\w-z]`)), []);
  assert.deepEqual(plain(rewriteSafariRegex('a{0}')), []);
});

test('leaves ambiguous escapes and oversized repetitions unavailable', () => {
  for (const pattern of [String.raw`\x41{3}`, String.raw`\u0041{2}`, 'a{9}', '((((a{8}){8}){8}){8}){8}'])
    assert.deepEqual(plain(rewriteSafariRegex(pattern)), [], pattern);
});

test('does not reinterpret POSIX classes or mistake an escaped bracket for one', () => {
  for (const pattern of [
    '/item/[[:alpha:]]{2}$',
    '/item/[^[:digit:]]{2}$',
    '/item/[a[:^alpha:]]{2}$',
  ])
    assert.deepEqual(plain(rewriteSafariRegex(pattern)), [], pattern);
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`^[\[:x]\d{2}$`)), [
    String.raw`^[\[:x][0-9][0-9]$`
  ]);
});

function rule(id, regexFilter, type = 'block') {
  return {
    action: {type},
    condition: {
      regexFilter,
      isUrlFilterCaseSensitive: true,
      initiatorDomains: ['example.test'],
      excludedInitiatorDomains: ['excluded.example.test'],
      resourceTypes: ['script'],
    },
    id,
    priority: 2,
  };
}

function requestApi(isSupported) {
  return {
    isRegexSupported: async ({regex, isCaseSensitive}) => {
      assert.equal(isCaseSensitive, true);
      return {isSupported: isSupported(regex)};
    },
  };
}

test('keeps condition fields and has stable source IDs when registering branches', async () => {
  const first = rule(1, 'plain');
  const expanded = rule(2, '(alpha|beta)');
  const last = rule(3, 'plain');
  const api = requestApi(regex => !regex.includes('|'));
  const {addRules, report} = await prepareSafariSessionRules([first, expanded, last], api, []);
  assert.deepEqual(plain(report), {translated: 1, unsupported: 0, quotaSkipped: 0});
  assert.deepEqual(Array.from(addRules, converted => safariSourceRuleId(converted.id)), [1, 2, 2, 3]);
  assert.equal(new Set(addRules.map(converted => converted.id)).size, 4);
  for (const converted of addRules.slice(1, 3)) {
    assert.deepEqual(plain(converted.condition), {
      ...expanded.condition,
      regexFilter: converted.condition.regexFilter,
    });
    assert.equal(converted.priority, expanded.priority);
    assert.equal(converted.action.type, expanded.action.type);
  }
});

test('drops an entire translation if even one branch fails Safari validation', async () => {
  const api = requestApi(regex => !regex.includes('|') && !regex.includes('beta'));
  const source = rule(2, '(alpha|beta)');
  const result = await prepareSafariSessionRules([source], api, []);
  assert.equal(result.addRules.length, 0);
  assert.equal(result.report.unsupported, 1);
  assert.equal(result.skippedRules[0].rule, source);
  assert.equal(result.skippedRules[0].reason, 'unsupportedFilter');
});

test('keeps unknown character-class semantics out of the native rule batch', async () => {
  const sources = [rule(1, '/item/[[:alpha:]]{2}$'), rule(2, '/item/[[:alpha:]]$')];
  const api = requestApi(regex => {
    assert.fail('WebKit validation accepts different semantics for ' + regex);
  });
  const result = await prepareSafariSessionRules(sources, api, []);
  assert.equal(result.addRules.length, 0);
  assert.deepEqual(Array.from(result.skippedRules, ({rule, reason}) => [rule.id, reason]), [
    [1, 'unsupportedFilter'], [2, 'unsupportedFilter']
  ]);
});

test('leaves overlapping append header filters unavailable', async () => {
  const api = requestApi(regex => !regex.includes('|'));
  const appendRequest = rule(1, '(alpha|beta)', 'modifyHeaders');
  appendRequest.action.requestHeaders = [{header: 'Accept-Language', operation: 'append', value: 'en-GB'}];
  const appendResponse = rule(2, '(alpha|beta)', 'modifyHeaders');
  appendResponse.action.responseHeaders = [{header: 'Vary', operation: 'append', value: 'Accept-Encoding'}];
  const result = await prepareSafariSessionRules([appendRequest, appendResponse], api, []);
  assert.equal(result.addRules.length, 0);
  assert.equal(result.report.unsupported, 2);
});

test('splits idempotent set/remove header rules across supported branches', async () => {
  const api = requestApi(regex => !/[|{}]/.test(regex) && !regex.includes('\\w'));
  const pmg = rule(1, String.raw`\.pmg\.be\/((nl\/)?dossier|(fr\/)?fichier)\/`, 'modifyHeaders');
  pmg.action.responseHeaders = [{header: 'Content-Security-Policy', operation: 'set', value: 'script-src *;'}];
  const straitsTimes = rule(2, String.raw`\.straitstimes\.com\/(opinion\/|.+(\w+-){3,}.+\?rel=plus)`, 'modifyHeaders');
  straitsTimes.action.responseHeaders = [{header: 'Content-Security-Policy', operation: 'set', value: 'script-src *;'}];
  const bizJournals = rule(3, String.raw`\.bizjournals\.com\/.+\/(news|stories)\/.+\.html\?rel=plus`, 'modifyHeaders');
  bizJournals.action.responseHeaders = [{header: 'Content-Security-Policy', operation: 'set', value: 'script-src *;'}];
  const {addRules, skippedRules, report} = await prepareSafariSessionRules([pmg, straitsTimes, bizJournals], api, []);
  assert.equal(skippedRules.length, 0);
  assert.equal(addRules.length, 6);
  assert.deepEqual(plain(report), {translated: 3, unsupported: 0, quotaSkipped: 0});
  assert.deepEqual(Array.from(addRules, converted => safariSourceRuleId(converted.id)), [1, 1, 2, 2, 3, 3]);
  for (const converted of addRules)
    assert.deepEqual(plain(converted.action), pmg.action);
});

test('converts match-all empty-match regexes to urlFilter without calling isRegexSupported', async () => {
  const api = requestApi(regex => {
    assert.fail('Should convert match-all regex before WebKit validation: ' + regex);
  });
  const serra = {
    id: 1,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      responseHeaders: [{header: 'Content-Security-Policy', operation: 'set', value: 'script-src *;'}],
    },
    condition: {
      requestDomains: ['menorca.info'],
      regexFilter: '^',
      resourceTypes: ['main_frame', 'sub_frame'],
    },
  };
  const {addRules, skippedRules, report} = await prepareSafariSessionRules([serra], api, []);
  assert.equal(skippedRules.length, 0);
  assert.equal(addRules.length, 1);
  assert.deepEqual(plain(addRules[0].condition), {
    requestDomains: ['menorca.info'],
    urlFilter: '*',
    resourceTypes: ['main_frame', 'sub_frame'],
  });
  assert.deepEqual(plain(report), {translated: 0, unsupported: 0, quotaSkipped: 0});
});

test('keeps a header action intact when its URL filter can be rewritten as one rule', async () => {
  const source = rule(2, String.raw`^/item/\d{4}$`, 'modifyHeaders');
  source.action.requestHeaders = [{header: 'Accept-Language', operation: 'set', value: 'en-GB'}];
  const api = requestApi(regex => !/[\\{}]/.test(regex));
  const {addRules, report} = await prepareSafariSessionRules([source], api, []);
  assert.equal(addRules.length, 1);
  assert.deepEqual(plain(addRules[0].action), source.action);
  assert.equal(addRules[0].condition.regexFilter, '^/item/[0-9][0-9][0-9][0-9]$');
  assert.equal(report.translated, 1);
});

test('retains direct rules and skips whole expansions when the browser limit is reached', async () => {
  const api = {...requestApi(regex => !regex.includes('|')), MAX_NUMBER_OF_SESSION_RULES: 3};
  const source = rule(1, '(a|b)');
  const result = await prepareSafariSessionRules([source, rule(2, 'direct')], api, [rule(3, 'existing')]);
  assert.deepEqual(Array.from(result.addRules, converted => safariSourceRuleId(converted.id)), [2]);
  assert.deepEqual(plain(result.report), {translated: 0, unsupported: 0, quotaSkipped: 1});
  assert.equal(result.skippedRules[0].rule, source);
  assert.equal(result.skippedRules[0].reason, 'ruleLimit');
});

test('caps direct rules when the session or regex limit is reached', async () => {
  const api = {
    ...requestApi(() => true),
    MAX_NUMBER_OF_SESSION_RULES: 3,
    MAX_NUMBER_OF_REGEX_RULES: 1
  };
  const urlRule = {id: 1, action: {type: 'block'}, condition: {urlFilter: '||example.test'}};
  const regex1 = rule(2, '/paywall-a\\.js');
  const regex2 = rule(3, '/paywall-b\\.js');
  const result = await prepareSafariSessionRules([urlRule, regex1, regex2], api, []);
  assert.deepEqual(Array.from(result.addRules, converted => safariSourceRuleId(converted.id)), [1, 2]);
  assert.deepEqual(plain(result.report), {translated: 0, unsupported: 0, quotaSkipped: 1});
  assert.equal(result.skippedRules[0].rule, regex2);
  assert.equal(result.skippedRules[0].reason, 'ruleLimit');
});

test('drops only request headers Safari rejects and removes rules left with no headers', () => {
  const standard = {header: 'Accept-Language', operation: 'set', value: 'en-GB'};
  const custom = {header: 'X-Fixture-Header', operation: 'set', value: 'fixture'};
  const mixed = {
    id: 1,
    action: {type: 'modifyHeaders', requestHeaders: [standard, custom]},
    condition: {urlFilter: '||example.test'},
  };
  const customOnly = {
    id: 2,
    action: {type: 'modifyHeaders', requestHeaders: [custom]},
    condition: {urlFilter: '||custom-only.test'},
  };
  const block = rule(3, '/fixture.js');
  const rejected = new Set(['x-fixture-header']);
  const filtered = filterSafariRequestHeaderRules([mixed, customOnly, block], rejected);
  assert.deepEqual(plain(filtered), [{...mixed, action: {...mixed.action, requestHeaders: [standard]}}, block]);
  assert.deepEqual(plain(filterSafariRequestHeaderRules([mixed, customOnly], new Set())), [mixed, customOnly]);
  assert.deepEqual(mixed.action.requestHeaders, [standard, custom]);
});

test('handles escaped backslashes, completed ranges, non-capturing groups, empty branches, and nested edge anchors', () => {
  // Escaped backslash before hyphen followed by \d is a range (unsupported).
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`[a\\-\d]+`)), []);
  // Completed a-z range followed by literal hyphen and \w is safe.
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`^[a-z-\w]+$`)), ['^[a-z-A-Za-z0-9_]+$']);
  // Unsupported \x escape inside character class must stay unavailable.
  assert.deepEqual(plain(rewriteSafariRegex(String.raw`[\x41]{2}`)), []);
  // Non-capturing groups rewrite without "(?:" and empty alternatives omit empty "()".
  assert.deepEqual(plain(rewriteSafariRegex('^https://example\\.test/(?:a|b)\\.js$')), [
    '^https://example\\.test/(a)\\.js$',
    '^https://example\\.test/(b)\\.js$'
  ]);
  assert.deepEqual(plain(rewriteSafariRegex('^(a|)b$')), ['^(a)b$', '^b$']);
  // Nested edge anchors unwrap all enclosing groups.
  assert.deepEqual(plain(rewriteSafariRegex('^https://example\\.test/((a\\.js$|b\\.js$)|c\\.js$)')), [
    '^https://example\\.test/a\\.js$',
    '^https://example\\.test/b\\.js$',
    '^https://example\\.test/c\\.js$'
  ]);
});

test('translates bundled sites.js session rules under WebKit-like regex constraints', async () => {
  const extRoot = join(__dirname, '../Extension');
  const manifest = JSON.parse(readFileSync(join(extRoot, 'manifest.json'), 'utf8'));
  let capturedRules = [];
  const browserMock = {
    runtime: {
      getManifest: () => manifest,
      onInstalled: {addListener: () => {}},
      onMessage: {addListener: () => {}},
      getURL: target => target
    },
    storage: {
      local: {get: async defaults => ({...defaults}), set: async () => {}},
      session: {get: async () => ({}), set: async () => {}},
      onChanged: {addListener: () => {}}
    },
    tabs: {
      onUpdated: {addListener: () => {}},
      onRemoved: {addListener: () => {}},
      onActivated: {addListener: () => {}},
      query: async () => []
    },
    declarativeNetRequest: {
      getSessionRules: async () => [],
      updateSessionRules: async ({addRules = []}) => {
        capturedRules = addRules;
      },
      isRegexSupported: async ({regex}) => ({
        isSupported: Boolean(regex) && !/(?:^|[^\\])\|/.test(regex) &&
          !/\\[wd]/.test(regex) && !/\{\d/.test(regex) && !/\(\?:/.test(regex)
      })
    },
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {}
    },
    permissions: {contains: async () => false},
    cookies: {getAll: async () => [], remove: async () => {}}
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
  for (const rel of [
    'sites.js',
    'lib/safari-rule-translator.js',
    'lib/safari-site-settings.js',
    'lib/safari-background-helpers.js',
    'background.js'
  ]) {
    runInNewContext(readFileSync(join(extRoot, rel), 'utf8'), context, {filename: rel});
  }

  await runInNewContext('siteSettingsReady', context);
  assert.ok(capturedRules.length > 0, 'expected translated Safari session rules from bundled sites.js');
  for (const converted of capturedRules) {
    if (converted.condition.regexFilter) {
      assert.equal(converted.condition.regexFilter.includes('(?:'), false);
      assert.equal(/\\[wd]/.test(converted.condition.regexFilter), false);
    }
  }
});
