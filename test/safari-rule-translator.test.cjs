const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const {runInNewContext} = require('node:vm');

const translator = runInNewContext(
  readFileSync(join(__dirname, '../Extension/lib/safari-rule-translator.js'), 'utf8') +
  '\n({splitSafariRegexAlternatives, prepareSafariSessionRules, safariSourceRuleId})'
);
const {splitSafariRegexAlternatives, prepareSafariSessionRules, safariSourceRuleId} = translator;
const plain = value => JSON.parse(JSON.stringify(value));

test('expands nested alternatives while retaining URL anchors and scope', () => {
  const regex = String.raw`^https://cdn\.example\.test/(alpha|(?:beta|gamma))/(v1|v2)\.js$`;
  const equivalents = splitSafariRegexAlternatives(regex);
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
  assert.deepEqual(plain(splitSafariRegexAlternatives(regex)), [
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
    assert.equal(splitSafariRegexAlternatives(pattern).length, 0, pattern);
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
  const result = await prepareSafariSessionRules([rule(2, '(alpha|beta)')], api, []);
  assert.equal(result.addRules.length, 0);
  assert.equal(result.report.unsupported, 1);
});

test('does not duplicate actions that can have conflicting effects', async () => {
  const api = requestApi(regex => !regex.includes('|'));
  const result = await prepareSafariSessionRules([rule(2, '(alpha|beta)', 'modifyHeaders')], api, []);
  assert.equal(result.addRules.length, 0);
  assert.equal(result.report.unsupported, 1);
});

test('retains direct rules and skips whole expansions when the browser limit is reached', async () => {
  const api = {...requestApi(regex => !regex.includes('|')), MAX_NUMBER_OF_SESSION_RULES: 3};
  const result = await prepareSafariSessionRules([rule(1, '(a|b)'), rule(2, 'direct')], api, [rule(3, 'existing')]);
  assert.deepEqual(Array.from(result.addRules, converted => safariSourceRuleId(converted.id)), [2]);
  assert.deepEqual(plain(result.report), {translated: 0, unsupported: 0, quotaSkipped: 1});
});
