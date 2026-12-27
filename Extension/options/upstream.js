function requestUpstreamAccess() {
  return browser.permissions.request({origins: ['https://gitflic.ru/*']}).catch(() => false);
}
