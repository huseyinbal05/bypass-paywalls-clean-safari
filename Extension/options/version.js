var versionSpan = document.getElementById('version');
if (versionSpan)
  versionSpan.textContent = 'v' + browser.runtime.getManifest().version;

function isNewerVersion(candidate) {
  if (!/^\d+(?:\.\d+){0,3}$/.test(candidate || ''))
    return false;
  const current = browser.runtime.getManifest().version.split('.').map(Number);
  const remote = candidate.split('.').map(Number);
  let comparison = 0;
  for (let i = 0; i < Math.max(current.length, remote.length) && !comparison; i++)
    comparison = (remote[i] || 0) - (current[i] || 0);
  return comparison > 0;
}

function isIOS() {
  const ua = globalThis.navigator?.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) ||
    (globalThis.navigator?.platform === 'MacIntel' && (globalThis.navigator?.maxTouchPoints || 0) > 1);
}

function renderUpdateNotice({safariUpdateVersion, safariUpstreamVersion} = {}) {
  const updateSpan = document.getElementById('version_new');
  if (!updateSpan)
    return;
  updateSpan.replaceChildren();
  const releaseLink = document.createElement('a');
  const ios = isIOS();
  if (ios) {
    releaseLink.href = 'https://github.com/huseyinbal05/bypass-paywalls-clean-safari';
    releaseLink.target = '_blank';
    releaseLink.rel = 'noopener noreferrer';
  } else {
    releaseLink.href = 'bpc-safari://update';
  }
  if (isNewerVersion(safariUpdateVersion)) {
    releaseLink.title = ios ? 'View the Safari repository on GitHub' : 'Open the app to install the Safari update';
    releaseLink.textContent = 'Update available (v' + safariUpdateVersion + ')';
    updateSpan.append(releaseLink);
  } else if (isNewerVersion(safariUpstreamVersion)) {
    releaseLink.title = ios ? 'View the Safari repository on GitHub' : 'Open the app to check for a Safari update';
    releaseLink.textContent = 'Upstream v' + safariUpstreamVersion + ' released; Safari update may follow';
    updateSpan.append(releaseLink);
  }
}

browser.storage.local.get(['safariUpdateVersion', 'safariUpstreamVersion'])
  .then(values => renderUpdateNotice(values));
if (document.currentScript?.id !== 'popup') {
  browser.runtime.sendMessage({request: 'check_upstream_version_when_due'}).then(result => {
    if (result?.ok) {
      renderUpdateNotice({
        safariUpdateVersion: result.safariUpdateVersion,
        safariUpstreamVersion: result.newerVersion
      });
    }
  }).catch(() => {});
}
