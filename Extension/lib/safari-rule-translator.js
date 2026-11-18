'use strict';

const safariRegexBranchLimit = 16;

// Expand unquantified alternatives without changing anchors, groups, or character classes.
function splitSafariRegexAlternatives(regex) {
  if (!regex.includes('|'))
    return [];

  let cursor = 0;

  function readEscaped() {
    const next = regex[cursor + 1];
    if (!next || /[1-9k]/.test(next))
      throw new Error('Unsupported escape in a regex alternative');
    const start = cursor;
    cursor += 2;
    return regex.slice(start, cursor);
  }

  function readCharacterClass() {
    const start = cursor++;
    while (cursor < regex.length) {
      const character = regex[cursor++];
      if (character === ']')
        return regex.slice(start, cursor);
      if (character === '\\')
        cursor++;
    }
    throw new Error('Unclosed character class');
  }

  function readGroup() {
    let opening = regex[cursor++];
    if (regex[cursor] === '?') {
      if (!regex.startsWith('?:', cursor))
        throw new Error('Unsupported regex group');
      opening += '?:';
      cursor += 2;
    }

    const alternatives = readAlternatives();
    if (regex[cursor++] !== ')')
      throw new Error('Unclosed group');
    if (alternatives.length > 1 && /^[?*+{]$/.test(regex[cursor] ?? ''))
      throw new Error('Quantified alternatives');
    return alternatives.map(alternative => opening + alternative + ')');
  }

  function readAlternatives() {
    const alternatives = [];
    let sequence = [''];
    while (cursor < regex.length && regex[cursor] !== ')') {
      if (regex[cursor] === '|') {
        alternatives.push(...sequence);
        if (alternatives.length >= safariRegexBranchLimit)
          throw new Error('Too many regex alternatives');
        sequence = [''];
        cursor++;
        continue;
      }

      let part;
      switch (regex[cursor]) {
        case '(':
          part = readGroup();
          break;
        case '[':
          part = [readCharacterClass()];
          break;
        case '\\':
          part = [readEscaped()];
          break;
        default:
          part = [regex[cursor++]];
      }
      if (alternatives.length + sequence.length * part.length > safariRegexBranchLimit)
        throw new Error('Too many regex alternatives');
      sequence = sequence.flatMap(prefix => part.map(suffix => prefix + suffix));
    }
    return alternatives.concat(sequence);
  }

  try {
    // Safari can reject both valid-but-unsupported and malformed expressions.
    new RegExp(regex);
    const alternatives = readAlternatives();
    if (cursor !== regex.length || alternatives.length < 2 || alternatives.includes(''))
      return [];
    return [...new Set(alternatives)];
  } catch {
    return [];
  }
}

function safariSourceRuleId(id) {
  return Math.floor((id - 1) / safariRegexBranchLimit) + 1;
}

async function prepareSafariSessionRules(rules, requestApi, retainedRules) {
  const regexChecks = new Map();
  function supportsRegex(regex, isCaseSensitive) {
    const key = Number(isCaseSensitive) + ':' + regex;
    if (!regexChecks.has(key))
      regexChecks.set(key, requestApi.isRegexSupported({regex, isCaseSensitive}));
    return regexChecks.get(key);
  }

  const candidates = await Promise.all(rules.map(async rule => {
    const {regexFilter, isUrlFilterCaseSensitive = false} = rule.condition;
    if (!regexFilter || (await supportsRegex(regexFilter, isUrlFilterCaseSensitive)).isSupported)
      return {rule, conditions: [rule.condition], translated: false};
    // A single request can match multiple branches. Only duplicate the idempotent block action.
    if (rule.action.type !== 'block')
      return {rule, conditions: [], translated: false};
    const alternatives = splitSafariRegexAlternatives(regexFilter);
    const results = await Promise.all(alternatives.map(regex => supportsRegex(regex, isUrlFilterCaseSensitive)));
    const conditions = results.every(result => result.isSupported)
      ? alternatives.map(regexFilter => ({...rule.condition, regexFilter}))
      : [];
    return {rule, conditions, translated: conditions.length > 0};
  }));

  const sessionLimit = requestApi.MAX_NUMBER_OF_SESSION_RULES ??
    requestApi.MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES ?? Infinity;
  const regexLimit = requestApi.MAX_NUMBER_OF_REGEX_RULES ?? Infinity;
  // Give direct matches priority over translated rules, and install all branches together.
  const original = candidates.filter(candidate => candidate.conditions.length && !candidate.translated);
  const directRegexCount = original.filter(candidate => candidate.rule.condition.regexFilter).length;
  const retainedRegexCount = retainedRules.filter(rule => rule.condition.regexFilter).length;
  let available = Math.min(sessionLimit - retainedRules.length - original.length,
    regexLimit - retainedRegexCount - directRegexCount);

  const addRules = [];
  const report = {translated: 0, unsupported: 0, quotaSkipped: 0};
  for (const {rule, conditions, translated} of candidates) {
    if (!conditions.length) {
      report.unsupported++;
      continue;
    }
    if (translated) {
      if (conditions.length > available) {
        report.quotaSkipped++;
        continue;
      }
      available -= conditions.length;
      report.translated++;
    }
    // Each source ID owns a range so incremental updates can replace all its branches.
    const firstId = (rule.id - 1) * safariRegexBranchLimit + 1;
    addRules.push(...conditions.map((condition, index) => ({...rule, id: firstId + index, condition})));
  }
  return {addRules, report};
}
