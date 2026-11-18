var versionSpan = document.getElementById('version');
if (versionSpan)
  versionSpan.textContent = 'v' + browser.runtime.getManifest().version;

function renderUpstreamVersion(safariUpstreamVersion) {
  const updateSpan = document.getElementById('version_new');
  if (!updateSpan)
    return;
  updateSpan.replaceChildren();
  if (!safariUpstreamVersion)
    return;
  const releaseLink = document.createElement('a');
  releaseLink.href = 'https://gitflic.ru/project/magnolia1234/bypass-paywalls-chrome-clean';
  releaseLink.target = '_blank';
  releaseLink.rel = 'noopener noreferrer';
  releaseLink.textContent = 'Upstream v' + safariUpstreamVersion + ' available';
  updateSpan.append(releaseLink);
}
browser.storage.local.get('safariUpstreamVersion')
  .then(({safariUpstreamVersion}) => renderUpstreamVersion(safariUpstreamVersion));
if (document.currentScript?.id !== 'popup') {
  browser.runtime.sendMessage({request: 'check_upstream_version_when_due'}).then(result => {
    if (result?.ok)
      renderUpstreamVersion(result.newerVersion);
  }).catch(() => {});
}
