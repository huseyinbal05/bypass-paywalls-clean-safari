'use strict';

function isSafeSanitizedUrl(rawValue, {allowDataImage = false, requireHttp = false} = {}) {
  if (typeof rawValue !== 'string')
    return false;
  const trimmed = rawValue.trim();
  if (!trimmed)
    return !requireHttp;
  if (allowDataImage && /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=]+$/i.test(trimmed))
    return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }
  if (requireHttp || trimmed.startsWith('//'))
    return false;
  // Strip ASCII control/whitespace before checking for obfuscated scheme prefixes.
  const collapsed = trimmed.replace(/[\u0000-\u0020]+/g, '');
  return !/^(?:javascript|vbscript|data):/i.test(collapsed);
}

function sanitizeSrcset(rawValue) {
  if (typeof rawValue !== 'string' || !rawValue.trim())
    return '';
  const kept = [];
  for (const part of rawValue.split(',')) {
    const trimmed = part.trim();
    if (!trimmed)
      continue;
    const spaceIdx = trimmed.search(/\s/);
    const url = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
    const descriptor = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx);
    if (!isSafeSanitizedUrl(url))
      return null;
    kept.push(url + descriptor);
  }
  return kept.join(', ');
}

function safariSanitizeHtml(html, options = {}) {
  if (typeof html !== 'string' || !html)
    return '';
  if (typeof DOMParser !== 'function')
    return '';

  const blockedTags = new Set([
    'script', 'style', 'noscript', 'object', 'embed', 'applet', 'base', 'meta',
    'link', 'form', 'input', 'button', 'textarea', 'select', 'option',
    'template', 'svg', 'math', 'iframe', 'frame', 'frameset'
  ]);
  const optionalEmbedTags = new Set(['iframe', 'embed']);
  const requestedTags = Array.isArray(options?.ADD_TAGS)
    ? options.ADD_TAGS.map(tag => String(tag).toLowerCase())
    : [];
  for (const tag of requestedTags) {
    if (optionalEmbedTags.has(tag))
      blockedTags.delete(tag);
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const root = doc?.body;
  if (!root)
    return '';

  function cleanNode(node) {
    for (const child of Array.from(node.childNodes || [])) {
      if (child.nodeType === 8) {
        child.remove();
        continue;
      }
      if (child.nodeType !== 1)
        continue;
      const tag = String(child.tagName || '').toLowerCase();
      if (blockedTags.has(tag)) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes || [])) {
        const name = String(attr.name || '').toLowerCase();
        const value = String(attr.value || '');
        if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction' || name === 'xlink:href') {
          child.removeAttribute(attr.name);
          continue;
        }
        if (name === 'style' && /(?:url\s*\(|expression\s*\(|javascript:|vbscript:)/i.test(value)) {
          child.removeAttribute(attr.name);
          continue;
        }
        if (name === 'srcset') {
          const cleaned = sanitizeSrcset(value);
          if (cleaned === null)
            child.removeAttribute(attr.name);
          else
            child.setAttribute(attr.name, cleaned);
          continue;
        }
        if (name === 'href' || name === 'src' || name === 'poster' || name === 'action' || name === 'data') {
          const allowDataImage = (tag === 'img' && name === 'src');
          const requireHttp = optionalEmbedTags.has(tag) && name === 'src';
          if (!isSafeSanitizedUrl(value, {allowDataImage, requireHttp}))
            child.removeAttribute(attr.name);
        }
      }
      if (optionalEmbedTags.has(tag)) {
        const embedSrc = child.getAttribute?.('src');
        if (!isSafeSanitizedUrl(embedSrc, {requireHttp: true})) {
          child.remove();
          continue;
        }
      }
      cleanNode(child);
    }
  }

  cleanNode(root);
  return root.innerHTML || '';
}

if (typeof globalThis.DOMPurify !== 'function') {
  var DOMPurify = function DOMPurify() {};
  DOMPurify.sanitize = safariSanitizeHtml;
  DOMPurify.removed = [];
  globalThis.DOMPurify = DOMPurify;
}
