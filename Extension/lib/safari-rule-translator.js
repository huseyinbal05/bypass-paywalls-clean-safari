'use strict';

const safariRegexBranchLimit = 16;
const safariRegexRepeatLimit = 8;
const safariRegexLengthLimit = 4096;
const safariRegexWordCharacters = 'A-Za-z0-9_';

function hasPosixCharacterClass(regex) {
  if (!regex.includes('[:'))
    return false;
  let insideClass = false;
  for (let index = 0; index < regex.length; index++) {
    switch (regex[index]) {
      case '\\':
        index++;
        break;
      case '[':
        if (insideClass && regex[index + 1] === ':')
          return true;
        insideClass = true;
        break;
      case ']':
        insideClass = false;
        break;
    }
  }
  return false;
}

// Rewrite a subset of RE2 patterns for WebKit's URL filter parser.
function rewriteSafariRegex(regex) {
  if (hasPosixCharacterClass(regex))
    return [];
  let cursor = 0;

  function readEscaped() {
    const next = regex[cursor + 1];
    if (!next || /[0-9kpcuxP]/.test(next))
      throw new Error('Unsupported escape in a regex rewrite');
    const start = cursor;
    cursor += 2;
    if (next === 'w')
      return '[' + safariRegexWordCharacters + ']';
    if (next === 'd')
      return '[0-9]';
    return regex.slice(start, cursor);
  }

  function expandCharacterClass(token) {
    const body = token.slice(1, -1);
    const negated = body.startsWith('^') ? '^' : '';
    const content = negated ? body.slice(1) : body;
    let expanded = '';
    let canStartRange = false;
    let inRange = false;
    for (let i = 0; i < content.length; i++) {
      if (content[i] === '\\' && i + 1 < content.length) {
        const next = content[i + 1];
        if (/[0-9kpcuxP]/.test(next))
          throw new Error('Unsupported escape in character class');
        if (next === 'w' || next === 'd') {
          const followedByRange = !inRange && i + 3 < content.length && content[i + 2] === '-';
          if (inRange || followedByRange)
            throw new Error('Unsupported shorthand range in character class');
          expanded += next === 'w' ? safariRegexWordCharacters : '0-9';
          canStartRange = false;
          i++;
          continue;
        }
        expanded += content.slice(i, i + 2);
        canStartRange = !inRange;
        inRange = false;
        i++;
        continue;
      }
      if (content[i] === '-' && canStartRange && i + 1 < content.length) {
        expanded += '-';
        inRange = true;
        canStartRange = false;
        continue;
      }
      expanded += content[i];
      canStartRange = !inRange;
      inRange = false;
    }
    return '[' + negated + expanded + ']';
  }

  function readCharacterClass() {
    const start = cursor++;
    while (cursor < regex.length) {
      const character = regex[cursor++];
      if (character === ']')
        return expandCharacterClass(regex.slice(start, cursor));
      if (character === '\\')
        cursor++;
    }
    throw new Error('Unclosed character class');
  }

  function readGroup() {
    const start = cursor;
    const opening = regex[cursor++];
    if (regex[cursor] === '?') {
      if (!regex.startsWith('?:', cursor))
        throw new Error('Unsupported regex group');
      cursor += 2;
    }

    const alternatives = readAlternatives();
    if (regex[cursor++] !== ')')
      throw new Error('Unclosed group');
    if (alternatives.length > 1 && /^[?*+{]$/.test(regex[cursor] ?? ''))
      throw new Error('Quantified alternatives');
    // WebKit requires anchors at the edge of the filter, so drop the wrapper when
    // splitting a group at the start or end of the pattern or around edge anchors.
    const unwrapForEdgeAnchor = alternatives.length > 1 && (
      (start === 0 && cursor === regex.length) ||
      alternatives.some(alternative => alternative.startsWith('^') || alternative.endsWith('$'))
    );
    if (unwrapForEdgeAnchor)
      return alternatives;
    return alternatives.map(alternative => alternative === '' ? '' : opening + alternative + ')');
  }

  function expandRepetition(atom) {
    if (regex[cursor] !== '{')
      return atom;
    const quantifier = /^\{(\d+)(?:,(\d*))?\}\??/.exec(regex.slice(cursor));
    if (!quantifier)
      return atom;

    const [, lower, upper] = quantifier;
    const min = Number(lower);
    const max = upper === undefined ? min : upper === '' ? Infinity : Number(upper);
    const expandedCopies = max === Infinity ? min + 1 : max;
    if (max === 0 || min > safariRegexRepeatLimit ||
        (max !== Infinity && max > safariRegexRepeatLimit) ||
        (atom.length + 1) * expandedCopies > safariRegexLengthLimit)
      throw new Error('Repetition outside the supported range');

    cursor += quantifier[0].length;
    return atom.repeat(min) + (max === Infinity ? atom + '*' : (atom + '?').repeat(max - min));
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
      let repeatable = true;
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
          repeatable = !'^$?*+{}'.includes(regex[cursor]);
          part = [regex[cursor++]];
      }
      if (repeatable && part.length === 1)
        part[0] = expandRepetition(part[0]);
      if (alternatives.length + sequence.length * part.length > safariRegexBranchLimit)
        throw new Error('Too many regex alternatives');
      sequence = sequence.flatMap(prefix => part.map(suffix => prefix + suffix));
      if (sequence.some(branch => branch.length > safariRegexLengthLimit))
        throw new Error('Regex rewrite is too long');
    }
    return alternatives.concat(sequence);
  }

  try {
    // Safari can reject both valid-but-unsupported and malformed expressions.
    new RegExp(regex);
    const alternatives = readAlternatives();
    if (cursor !== regex.length || alternatives.includes('') ||
        (alternatives.length === 1 && alternatives[0] === regex))
      return [];
    return [...new Set(alternatives)];
  } catch {
    return [];
  }
}

function safariSourceRuleId(id) {
  return Math.floor((id - 1) / safariRegexBranchLimit) + 1;
}

function filterSafariRequestHeaderRules(rules, unsupportedHeaders) {
  return rules.flatMap(rule => {
    const original = rule.action.requestHeaders;
    if (!original)
      return [rule];

    const requestHeaders = original.filter(({header}) => !unsupportedHeaders.has(header.toLowerCase()));
    if (!requestHeaders.length)
      return [];
    if (requestHeaders.length === original.length)
      return [rule];
    return [{...rule, action: {...rule.action, requestHeaders}}];
  });
}

function isMatchAllRegex(regex) {
  return /^(?:\^|\$|\^?\.\*\$?)$/.test(regex);
}

function canSplitSafariRule(rule) {
  if (rule.action.type === 'block')
    return true;
  if (rule.action.type !== 'modifyHeaders')
    return false;
  const headers = [...(rule.action.requestHeaders ?? []), ...(rule.action.responseHeaders ?? [])];
  // Splitting is safe when every header edit is idempotent (set/remove), but not for append.
  return headers.length > 0 && headers.every(({operation}) => operation === 'set' || operation === 'remove');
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
    // WebKit rejects empty-matching regexes like "^"; match all URLs via urlFilter instead.
    if (regexFilter && isMatchAllRegex(regexFilter)) {
      const {regexFilter: _ignored, ...rest} = rule.condition;
      return {rule, conditions: [{...rest, urlFilter: '*'}], translated: false};
    }
    // WebKit can accept a POSIX class while interpreting its brackets as literals.
    if (regexFilter && hasPosixCharacterClass(regexFilter))
      return {rule, conditions: [], translated: false};
    if (!regexFilter || (await supportsRegex(regexFilter, isUrlFilterCaseSensitive)).isSupported)
      return {rule, conditions: [rule.condition], translated: false};
    if (rule.action.type !== 'block' && rule.action.type !== 'modifyHeaders')
      return {rule, conditions: [], translated: false};
    const alternatives = rewriteSafariRegex(regexFilter);
    if (alternatives.length > 1 && !canSplitSafariRule(rule))
      return {rule, conditions: [], translated: false};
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
  const retainedRegexCount = retainedRules.filter(rule => rule.condition.regexFilter).length;
  let sessionRemaining = Math.max(0, sessionLimit - retainedRules.length);
  let regexRemaining = Math.max(0, regexLimit - retainedRegexCount);

  const selected = new Set();
  for (const candidate of candidates) {
    if (!candidate.conditions.length || candidate.translated)
      continue;
    const needsRegex = candidate.conditions[0].regexFilter ? 1 : 0;
    if (1 > sessionRemaining || needsRegex > regexRemaining)
      continue;
    selected.add(candidate);
    sessionRemaining -= 1;
    regexRemaining -= needsRegex;
  }

  let available = Math.min(sessionRemaining, regexRemaining);
  const addRules = [];
  const skippedRules = [];
  const report = {translated: 0, unsupported: 0, quotaSkipped: 0};
  for (const candidate of candidates) {
    const {rule, conditions, translated} = candidate;
    if (!conditions.length) {
      report.unsupported++;
      skippedRules.push({rule, reason: 'unsupportedFilter'});
      continue;
    }
    if (translated) {
      if (conditions.length > available) {
        report.quotaSkipped++;
        skippedRules.push({rule, reason: 'ruleLimit'});
        continue;
      }
      available -= conditions.length;
      report.translated++;
    } else if (!selected.has(candidate)) {
      report.quotaSkipped++;
      skippedRules.push({rule, reason: 'ruleLimit'});
      continue;
    }
    // Each source ID owns a range so incremental updates can replace all its branches.
    const firstId = (rule.id - 1) * safariRegexBranchLimit + 1;
    addRules.push(...conditions.map((condition, index) => ({...rule, id: firstId + index, condition})));
  }
  return {addRules, skippedRules, report};
}
