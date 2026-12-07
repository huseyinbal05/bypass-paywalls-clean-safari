const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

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
    'lib/safari-background-helpers.js'
  ]) {
    const idx = scripts.indexOf(helper);
    assert.notEqual(idx, -1, `background.html must load ${helper}`);
    assert.ok(idx < bgIndex, `${helper} must load before background.js`);
  }
});
