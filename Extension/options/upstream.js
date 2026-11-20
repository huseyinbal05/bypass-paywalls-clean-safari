const safariHelperOrigins = [
  '*://*.ampproject.org/*',
  '*://archive.fo/*',
  '*://archive.is/*',
  '*://archive.li/*',
  '*://archive.md/*',
  '*://archive.ph/*',
  '*://archive.vn/*',
  '*://*.djservices.io/*',
  '*://*.mediafin.be/*'
];

function requestUpstreamAccess() {
  return browser.permissions.request({origins: ['https://gitflic.ru/*']});
}

function requestHelperOriginsAccess() {
  return browser.permissions.request({origins: safariHelperOrigins});
}
