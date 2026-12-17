<div align="center">
  <img src="Extension/bypass.png" alt="Bypass Paywalls Clean for Safari" width="72" height="72">
  <h1>Bypass Paywalls Clean for Safari</h1>
  <p>A native Safari Web Extension port of <a href="https://gitflic.ru/project/magnolia1234/bypass-paywalls-chrome-clean">Bypass Paywalls Clean for Chrome</a> for macOS 13+ (Apple Silicon &amp; Intel).</p>
  <p><img src="https://img.shields.io/badge/macOS-13%2B-111111?style=flat-square&logo=apple&logoColor=white" alt="macOS 13+"> <img src="https://img.shields.io/badge/Safari-Web%20Extension-006CFF?style=flat-square&logo=safari&logoColor=white" alt="Safari Web Extension"> <a href="https://github.com/huseyinbal05/bypass-paywalls-clean-safari/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/huseyinbal05/bypass-paywalls-clean-safari/test.yml?branch=main&style=flat-square&label=Tests" alt="Tests"></a> <a href="Extension/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License"></a></p>
  <p>
    <a href="#why-a-safari-extension">Why?</a> ·
    <a href="#supported-sites">Supported Sites</a> ·
    <a href="#installation">Install</a> ·
    <a href="#updating">Updating</a> ·
    <a href="#about-this-port">About</a> ·
    <a href="#development">Development</a>
  </p>
</div>

<!-- Add your screenshot (e.g. at docs/screenshot.png) and uncomment:
<p align="center">
  <img src="docs/screenshot.png" alt="Bypass Paywalls Clean for Safari" width="760">
</p>
-->

## Why a Safari Extension?

Userscripts and content-blocker filter lists can hide paywall overlays and block external scripts, but a native Safari extension also handles network-level cookie, CSP, and request-header rules:

| Capability | Userscript + Filters | Safari | Safari Tech Preview |
|---|:---:|:---:|:---:|
| Block paywall scripts & unhide DOM | ✓ | ✓ | ✓ |
| Clear `HttpOnly` cookies & block inline scripts (`CSP`) | — | ✓ | ✓ |
| Spoof `User-Agent` & `Referer` | — | ✓ | ✓ |
| Non-standard headers (`X-Forwarded-For`, custom headers) | — | Dropped\* | ✓ |

<sub>\* Standard Safari rejects certain non-standard request header names (<a href="https://bugs.webkit.org/show_bug.cgi?id=290922">WebKit bug 290922</a>).</sub>

## Supported Sites

Major publications from the bundled catalog, grouped by what is needed to open them:

### Safari Technology Preview
*Uses `X-Forwarded-For` or custom request headers.*

| Region | Publications |
|---|---|
| **US & International** | The Washington Post, Business Insider, NBC News, National Geographic, New York Post, The Daily Beast, The Economic Times *(ET Prime)*, Harper’s Magazine, Monocle, The Dallas Morning News, The Atlanta Journal-Constitution, The San Francisco Standard, The Epoch Times, Law.com |
| **Europe & Latin America** | Le Parisien, Handelsblatt, WirtschaftsWoche, Haaretz Group *(Haaretz, TheMarker)*, Gruppo GEDI *(La Repubblica, La Stampa)*, UOL, Wyborcza.pl Group, El Mercurio, Bonnier News Group *(Dagens Nyheter, etc.)* |

> [!NOTE]
> On standard Safari, the extension drops only the rejected header ([WebKit bug 290922](https://bugs.webkit.org/show_bug.cgi?id=290922)) and still applies each site’s other rules. Use **Safari Technology Preview** for full header support until the fix ships in Safari.

### Standard Safari
*Uses `User-Agent`/`Referer` spoofing, `HttpOnly` cookie clearing, or inline-script `CSP`.*

| Category | Publications |
|---|---|
| **Major News & Business** | The New York Times, The Wall Street Journal *(not Pro)*, Financial Times *(not `cn.`)*, The Independent *(UK & US)*, MarketWatch, Investor’s Business Daily, S&P Global, The Business Journals |
| **Magazines & Tech** | Condé Nast *(The New Yorker, Wired, Vanity Fair, Vogue, GQ, Architectural Digest)*, Scientific American, Inc., The Intercept *(regwall)*, National Review, Discover Magazine, Dwell, Adweek, The Wrap, Encyclopedia Britannica, Glassdoor *(regwall)* |
| **International** | El País, Times of India, The Japan Times, Business Standard, NRC, DPG Media *(De Volkskrant, Trouw, Het Parool, De Morgen)*, SPH Media *(The Straits Times, The Business Times)*, iNews *(UK)*, Ynet |

### Also Works with Userscript + Filters
*Uses script blocking, DOM unhiding, or `archive.is` fetch.*

Highlights include **Bloomberg**, **Reuters**, **CNN**, **Forbes**, **Fortune**, **The Atlantic**, **Medium**, **The Telegraph**, **Harvard Business Review**, **Le Monde**, **Der Spiegel**, **Nature**, and more.

<details>
<summary>Browse all 55+ highlighted sites in this tier</summary>

| Region / Category | Publications |
|---|---|
| **US & Global News** | Bloomberg *(not Terminal)*, Reuters, CNN, BBC USA, CNBC, USA Today, Fox News *(regwall)*, Politico *(regwall)*, Axios, Los Angeles Times, The Boston Globe, The Seattle Times, The Philadelphia Inquirer, Chicago Sun-Times, Hearst *(SF Chronicle, Houston Chronicle, Esquire, Popular Mechanics)* |
| **Business, Tech & Ideas** | Forbes, Fortune, ESPN, The Atlantic, Medium, Quora, Vox Media *(The Verge, New York Magazine, Vulture, Vox)*, Harvard Business Review, MIT Technology Review, MIT Sloan Management Review, Fast Company, Newsweek, Slate, Foreign Affairs, Foreign Policy, New Scientist, Nature *(regwall)*, Science, The New York Review of Books |
| **UK, Canada & Australia** | The Telegraph, The Spectator, New Statesman, London Review of Books, The Globe and Mail, The Toronto Star, The Irish Times, Australia News Corp & Nine *(The Australian, SMH, The Age, AFR)* |
| **Europe** | Le Monde, Le Figaro, Der Spiegel, Die Zeit, Süddeutsche Zeitung, Frankfurter Allgemeine Zeitung, Die Welt, Neue Zürcher Zeitung, Corriere della Sera |
| **Asia & Latin America** | South China Morning Post, The Hindu, The Indian Express, Hindustan Times, O Globo, La Nación |

</details>

If you only read sites in this third tier and don’t want to install Xcode, a userscript + content blocker is enough.

Plus 400+ other sites from upstream BPC — see [Extension/sites.js](Extension/sites.js) for the full catalog.

## Installation

Requires **macOS 13+** and a free Apple **Personal Team** in Xcode so Safari keeps the extension enabled permanently:

1. Install **Xcode**, open it once, and sign in under **Xcode → Settings → Accounts**.
2. Select your **Personal Team** → **Manage Certificates → + → Apple Development** *(skip if you already have one)*.
3. Clone, build, and install into **Applications**:
   ```sh
   git clone https://github.com/huseyinbal05/bypass-paywalls-clean-safari.git
   cd bypass-paywalls-clean-safari
   ./script/build_and_run.sh --install
   ```
4. Open **Safari → Settings → Extensions**, enable **Bypass Paywalls Clean for Safari**, and grant website access when prompted.

> [!TIP]
> If you have multiple signing certificates in Keychain, list them with `security find-identity -v -p codesigning` and pass `BPC_SIGNING_IDENTITY='<40-char hash>'` before `./script/build_and_run.sh --install`.

## Updating

- **Extension updates:** Click **Update available** in the Safari toolbar popup (or open the companion app in **Applications**). It pulls `Extension/` from `main`, updates the bundle in place, re-signs with your Keychain certificate in ~2 seconds, and relaunches without Xcode. *(If `App/` or `script/update_from_source.sh` changes, pull `main` and re-run `./script/build_and_run.sh --install`.)*
- **Live site rules:** Turn on **Check for online rule updates at startup** or click **Check updated sites** in **Options** to pull upstream site fixes directly from GitFlic.

## Notes

- **Website permissions:** Features that fetch from external services (`archive.is`) or pull live rule updates (`gitflic.ru`) require granting Safari website access for those domains or **All Websites**.
- **Version still shows old after an update:** Quit (`⌘Q`) and reopen Safari so it reloads the updated `.appex` bundle.
- **Privacy:** Everything runs locally. The Safari Web Extension runs inside the macOS App Sandbox, and in-app updates only pull `Extension/` from this repository and re-sign locally on your Mac.
- **Uninstall:** Quit Safari and move **Bypass Paywalls Clean for Safari.app** from `/Applications` to the Trash.

## About This Port

- **Close to upstream:** This repo tracks [Bypass Paywalls Clean for Chrome](https://gitflic.ru/project/magnolia1234/bypass-paywalls-chrome-clean) via [script/upstream-baseline.json](script/upstream-baseline.json). Upstream site definitions and local content scripts ([sites.js](Extension/sites.js), [cs_local/](Extension/cs_local/), [custom/sites_custom.json](Extension/custom/sites_custom.json)) stay untouched, while Safari-specific behavior lives in [Extension/lib/](Extension/lib/) (`safari-rule-translator.js`, `safari-site-settings.js`, `safari-background-helpers.js`) with minimal patches to [background.js](Extension/background.js), [manifest.json](Extension/manifest.json), and [options/](Extension/options/).
- **Safari adaptations:** Translates Chrome `declarativeNetRequest` regex rules into WebKit-compatible rules (validating every branch with `isRegexSupported`), drops only Safari-rejected headers per [WebKit bug 290922](https://bugs.webkit.org/show_bug.cgi?id=290922) instead of failing the whole rule batch, and runs the `.appex` inside the macOS App Sandbox while the companion app handles fast local re-signing updates.
- **Automated daily sync:** [.github/workflows/sync-upstream.yml](.github/workflows/sync-upstream.yml) checks GitFlic daily, 3-way merges upstream releases via [script/sync_upstream.py](script/sync_upstream.py), validates every JS file and unit test in a staged copy before pushing clean updates to `main`, and opens a conflict PR or issue when manual review is needed.

| Directory | What’s in it |
|---|---|
| [Extension/](Extension/) | Safari Web Extension source (`manifest.json`, `background.js`, `sites.js`, `cs_local/`, `options/`, `lib/`) |
| [App/](App/) | Native macOS companion app (`AppDelegate.swift`, `ViewController.swift`, in-app updater UI) |
| [script/](script/) | Installer/packager (`build_and_run.sh`), in-app updater (`update_from_source.sh`), upstream sync & metadata tools |
| [test/](test/) | Unit tests for rule translation, site settings, update notices, HTML resources, and upstream 3-way merging |

## Development

- **Local test build:** `./script/build_and_run.sh`
- **Tests & metadata check:**
  ```sh
  node --test test/*.test.cjs
  python3 -m unittest discover -s test -p 'test_sync_upstream.py'
  python3 script/update_metadata.py --check
  ```
- **Upstream sync:** `python3 script/sync_upstream.py --fetch` previews upstream releases; [.github/workflows/sync-upstream.yml](.github/workflows/sync-upstream.yml) runs daily 3-way merges against the baseline in [script/upstream-baseline.json](script/upstream-baseline.json).

---

<p align="center">
  Port of <a href="https://gitflic.ru/project/magnolia1234/bypass-paywalls-chrome-clean">Bypass Paywalls Clean for Chrome</a> · <a href="Extension/LICENSE">MIT License</a>
</p>
