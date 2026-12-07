# Bypass Paywalls Clean for Safari

A native Safari Web Extension port of [Bypass Paywalls Clean for Chrome](https://gitflic.ru/project/magnolia1234/bypass-paywalls-chrome-clean) for **macOS** (13+, Apple Silicon & Intel) and **iOS / iPadOS** (15+).

- Extension source lives in [Extension/](Extension/)
- Current imported upstream version is tracked in [script/upstream-baseline.json](script/upstream-baseline.json)
- Licensed under the original [MIT License](Extension/LICENSE)

## Highlights

- **Safari-native rule translation** — Rewrites Chrome `declarativeNetRequest` regex rules (character classes, repetitions, alternatives) into WebKit-compatible rules while keeping the original domain and resource scope.
- **Fast in-app updates on macOS** — Personal Team builds auto-check [update-metadata.json](update-metadata.json) on launch (and notify you if the companion app itself changed) and update `Extension/` in place in ~2 seconds using `/usr/bin/codesign` without rebuilding in Xcode. Clicking **Update available** inside the Safari toolbar popup opens the companion app (`bpc-safari://update`) on macOS or GitHub Releases on iOS/iPadOS.
- **Live online rule updates** — Built-in **Options → Check updated sites** pulls upstream site fixes directly from GitFlic inside Safari without reinstalling the app.
- **Automated upstream syncing, beta releases & CI** — Daily GitHub Actions workflow checks GitFlic for new Chrome releases, runs 3-way merges and Safari unit tests, auto-pushes clean updates to `main` (publishing updated Universal macOS beta ZIPs to GitHub Releases), and opens a pre-merged Draft PR when manual conflict resolution is needed.

---

## Choose an Install Method

| Method | Platform | Needs Xcode? | Needs “Allow unsigned extensions”? | In-App Updates? |
|---|---|---|---|---|
| **Free Personal Team** *(Recommended)* | macOS 13+ | Once (initial sign) | No | Yes (~2s, no Xcode) |
| **Beta ZIP** | macOS 13+ (Universal) | No | Yes (resets when Safari quits) | Opens GitHub Releases |
| **iOS / iPadOS build** | iOS / iPadOS 15+ | Yes | No (7-day renewal on free account) | Rebuild from Xcode |
| **Temporary Extension** | macOS | No | Developer menu | No (clears on quit / 24h) |

---

## Installation

### 1. macOS — Free Personal Team *(Recommended)*

A free Apple Account includes a **Personal Team** in Xcode, letting you sign the app for your Mac with an **Apple Development** certificate so Safari runs it with **Allow unsigned extensions** turned off.

1. Install **Xcode**, open it once, and sign in under **Xcode → Settings → Accounts**.
2. Select your **Personal Team** → **Manage Certificates → + → Apple Development** (skip if you already have one).
3. Find your 40-character signing identity hash in Terminal:
   ```sh
   security find-identity -v -p codesigning
   ```
4. Build and install into **Applications** (this also upgrades an existing beta install):
   ```sh
   BPC_SIGNING_IDENTITY='<40-character Apple Development hash>' ./script/build_and_run.sh --install
   ```
5. Open **Safari → Settings → Extensions**, enable **Bypass Paywalls Clean for Safari**, and grant website access when prompted. You can turn **Allow unsigned extensions** off.

### 2. macOS — Downloaded Beta ZIP *(No Xcode)*

Beta builds are Universal (`arm64` + `x86_64`, macOS 13+) and ad-hoc signed, which Safari treats as unsigned.

1. Download `Bypass Paywalls Clean for Safari.zip` from [GitHub Releases](https://github.com/huseyinbal05/bypass-paywalls-clean-safari/releases).
2. Unzip, move **Bypass Paywalls Clean for Safari.app** into **Applications**, and open it once. *(If macOS prompts to approve the download, see [Apple’s guide](https://support.apple.com/en-us/102445).)*
3. In Safari, enable **Settings → Advanced → Show features for web developers**, then turn on **Settings → Developer → Allow unsigned extensions** *(Safari resets this setting whenever you quit Safari)*.
4. Enable **Bypass Paywalls Clean for Safari** under **Safari → Settings → Extensions**.

### 3. iPhone & iPad (iOS / iPadOS)

1. Generate and open the iOS Xcode project:
   ```sh
   ./script/build_ios_project.sh --open
   ```
   *(If the default bundle identifier is already taken, pass a custom one: `BPC_IOS_BUNDLE_ID='com.yourname.bpc.safari' ./script/build_ios_project.sh --open`.)*
2. In Xcode, select your **Team** under **Signing & Capabilities** for both the **App** and **Extension** targets.
3. Connect your iPhone or iPad and click **Run** (trust your developer profile under **Settings → General → VPN & Device Management** if prompted).
4. Enable the extension in **Settings → Apps → Safari → Extensions**.

> **Note:** Free Personal Team iOS builds expire after 7 days and need to be re-run from Xcode. Paid Apple Developer Program accounts last 1 year.

### 4. Temporary Extension *(Quick Testing)*

1. Enable **Safari → Settings → Advanced → Show features for web developers**.
2. Choose **Settings → Developer → Add Temporary Extension** and select the [Extension/](Extension/) folder.
3. Click the toolbar icon on a site to grant access. Safari removes temporary extensions after 24 hours or when Safari quits.

---

## Updating

### Site rules (no app update needed)
Open **Options** from the Safari toolbar popup and turn on **Check for online rule updates at startup**, or click **Check updated sites** anytime to pull the latest upstream rules from GitFlic. **Clear updated sites** reverts to the bundled rules.

### Personal Team macOS build
- **From Safari:** When a new version is available, click **Update available (v…)** in the toolbar popup or Options page. On macOS, Safari opens the companion app (`bpc-safari://update`), which automatically fetches `Extension/` from `main`, updates the bundle in place, re-signs with your Keychain identity, and relaunches. (On iOS/iPadOS, the link opens GitHub Releases instead.)
- **From Applications:** Open **Bypass Paywalls Clean for Safari.app** — it performs a lightweight check against [update-metadata.json](update-metadata.json) on launch and shows **Update to `<version>` & Relaunch** when an update is ready. If `App/` or `script/update_from_source.sh` changed, the app also reminds you to rebuild when convenient.
- **From a local clone:** Double-click [Update Safari Extension.command](Update%20Safari%20Extension.command) in Finder to fetch `origin/main` for `Extension/` and reinstall using your local `App/` and `script/` files.

> **Tip:** If Safari still displays the previous version after updating, quit and reopen Safari. For changes to the macOS companion app itself (`App/` or `script/`), pull the latest `main` and run `./script/build_and_run.sh --install`.

### Downloaded Beta ZIP
Open the companion app and click **Open GitHub Releases…**, download the latest ZIP, replace the app in **Applications**, and re-enable **Allow unsigned extensions** in Safari if needed.

---

## Safari Compatibility & Notes

- **Custom request headers (`X-Forwarded-For`, etc.):** Standard Safari currently rejects certain non-standard request header names ([WebKit bug 290922](https://bugs.webkit.org/show_bug.cgi?id=290922)). The extension tries the original headers and gracefully drops only the rejected ones so other rules keep working; sites that strictly require custom headers currently need **Safari Technology Preview** until the WebKit fix ships in Safari.
- **External article fetches:** Some site rules fetch articles via external services (such as `archive.today`), which requires granting Safari website access for those domains or **All Websites**.
- **Early script injection:** Registers site scripts at `document_start` in `MAIN` world while respecting Safari’s website permissions and your site exclusions.
- **Storage:** Requests `unlimitedStorage` because WebKit rejected saving the full site catalog under its default storage quota. All settings stay local in Safari’s extension storage.
- **Sandboxing:** The Safari Web Extension (`.appex`) always runs inside the macOS **App Sandbox** (with `get-task-allow` stripped). Only the macOS companion host `.app` runs unsandboxed so it can perform fast in-app updates directly.

---

## Development & Maintenance

### Building & Packaging

| Command | What it does |
|---|---|
| `./script/build_and_run.sh` | Builds and opens a temporary macOS app for local testing |
| `./script/build_and_run.sh --install` | Builds from your working copy and installs to `/Applications` (auto-reuses your Keychain identity & bumps build number) |
| `BPC_SIGNING_IDENTITY=- ./script/build_and_run.sh --build-only` | Builds a Universal (`arm64` + `x86_64`, macOS 13+) ad-hoc release archive at `build/Bypass Paywalls Clean for Safari.zip` |
| `./script/build_ios_project.sh --open` | Generates the iOS / iPadOS Xcode project in `build/ios-project` and opens it |
| `./script/build_ios_project.sh --verify-build` | Generates and compiles the iOS project (unsigned) to verify build health |

### Syncing Upstream Chrome Releases

Preview the latest upstream release directly from GitFlic:

```sh
python3 script/sync_upstream.py --fetch
```

Apply clean changes (validates every `.js` file with `node --check` and runs all Safari tests in a staged copy before touching your workspace):

```sh
python3 script/sync_upstream.py /path/to/downloaded-upstream.zip --merge --base script/upstream-baseline.zip --apply
```

- After a successful manual import, replace `script/upstream-baseline.zip` with the same downloaded ZIP and commit it with the baseline JSON. The saved ZIP is needed for future 3-way merges.
- After any manual edit to `Extension/`, `App/`, or `script/update_from_source.sh`, refresh [update-metadata.json](update-metadata.json):
  ```sh
  python3 script/update_metadata.py
  ```
- When a Safari-customized file requires manual review, merge the relevant upstream change into `Extension/` and pass `--reviewed <path>` (relative to `Extension/`):
  ```sh
  python3 script/sync_upstream.py /path/to/downloaded-upstream.zip --merge --base script/upstream-baseline.zip --apply --reviewed background.js
  ```
- **Automated daily sync & beta releases:** [.github/workflows/sync-upstream.yml](.github/workflows/sync-upstream.yml) checks GitFlic daily using 3-way merging (with CRLF/LF normalization and manifest list merging). Clean test-passing updates refresh [update-metadata.json](update-metadata.json), push straight to `main`, and trigger [.github/workflows/release-beta.yml](.github/workflows/release-beta.yml) to publish a Universal macOS beta ZIP on GitHub Releases. If a file cannot be auto-merged cleanly, it runs `--write-conflicts` and opens a Draft PR on `sync/upstream-<version>` with conflict markers ready for review.

### Testing

Run all unit tests (rule translator, site settings, site catalog/title recovery, HTML resource checks, and upstream sync tests) and verify metadata freshness:

```sh
node --test test/*.test.cjs
python3 -m unittest discover -s test -p 'test_sync_upstream.py'
python3 script/update_metadata.py --check
```

[.github/workflows/test.yml](.github/workflows/test.yml) runs `node --check`, `node --test`, `test_sync_upstream.py`, `bash -n`, `py_compile`, and `update_metadata.py --check` automatically on every push and pull request.

#### Local network-blocking fixture (optional)
To verify request blocking and regex translation in Safari without relying on live news sites:

1. Run `python3 test/serve-network-fixture.py` in Terminal.
2. With the extension disabled, open `http://localhost:8765/` in Safari — all three scripts should report **Loaded**.
3. Enable the extension, go to **Custom → Import file**, select [test/network-fixture-site.json](test/network-fixture-site.json), and grant access to `localhost`.
4. Reload the page — the green and blue scripts should report **Did not load** while the control script stays **Loaded**.
5. Remove **Safari network test** from Custom and press **Control-C** in Terminal.

### Project Structure

```text
├── Extension/                  # Safari Web Extension source (manifest, background, content scripts, options)
│   └── lib/                    # Safari-specific rule translator & site-settings overrides
├── App/                        # macOS companion app (AppDelegate, ViewController, in-app updater UI)
├── script/
│   ├── build_and_run.sh        # macOS packager, Universal beta builder, and Personal Team installer
│   ├── update_from_source.sh   # Fast (~2s, no-Xcode) in-app updater script bundled in the app
│   ├── build_ios_project.sh    # iOS / iPadOS Xcode project generator
│   ├── sync_upstream.py        # Upstream Chrome importer with --fetch, 3-way --merge, and --write-conflicts
│   ├── update_metadata.py      # Generates and verifies update-metadata.json hashes and version
│   └── upstream-baseline.json  # Tracked upstream version and file SHA-256 baseline
├── test/                       # Node/Python unit tests and local loopback network fixture
├── .github/workflows/          # CI test suite (test.yml), daily upstream sync (sync-upstream.yml), and beta releases (release-beta.yml)
├── update-metadata.json        # Published version, extension_hash, and app_hash for fast update checks
└── Update Safari Extension.command  # Finder-clickable updater for local repository clones
```
