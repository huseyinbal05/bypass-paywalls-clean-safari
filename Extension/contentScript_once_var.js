// This script runs in the page's main world.
(() => {
  const hostname = window.location.hostname;
  const matches = domain => hostname === domain || hostname.endsWith('.' + domain);
  const automobilwoche = matches('automobilwoche.de');
  const lePoint = matches('lepoint.fr');
  const nzHerald = matches('nzherald.co.nz');
  const journal = matches('journaldemontreal.com') || matches('journaldequebec.com');

  function run() {
    if (journal) {
      document.querySelector('div.article-main-txt.composer-content')?.classList.remove('composer-content');
      return;
    }
    const content = window.Fusion?.globalContent;
    if (!content)
      return;
    if (automobilwoche)
      content._id = 0;
    if (automobilwoche || lePoint)
      content.content_restrictions = {};
    if (nzHerald)
      content.isPremium = false;
  }

  if (automobilwoche || lePoint || nzHerald || journal) {
    const schedule = () => {
      run();
      for (let n = 1; n < (journal ? 50 : 25); n++)
        window.setTimeout(run, n * 50);
    };
    schedule();
    // On slow pages, also cover values populated near the end of parsing.
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', schedule, {once: true});
  }
})();
