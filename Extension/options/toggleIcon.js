browser.runtime.sendMessage({
  request: 'update_toolbar_icon',
  dark: window.matchMedia('(prefers-color-scheme: dark)').matches
}).catch(() => {});
