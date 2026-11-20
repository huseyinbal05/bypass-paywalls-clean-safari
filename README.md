# Bypass Paywalls Clean for Safari

This macOS Safari Web Extension ports [Bypass Paywalls Clean for Chrome](https://gitflic.ru/project/magnolia1234/bypass-paywalls-chrome-clean). The extension files are in [Extension](Extension/), and the imported upstream version is recorded in [the sync baseline](script/upstream-baseline.json). The original [MIT license](Extension/LICENSE) applies.

## Install a beta build

When a beta is posted, download the app ZIP for your Mac from [GitHub Releases](https://github.com/huseyinbal05/bypass-paywalls-clean-safari/releases). You’ll need access to this repository. You can install the beta without Xcode. It uses ad-hoc signing, which Safari treats as unsigned. [Apple’s beta distribution guide](https://developer.apple.com/documentation/safariservices/distributing-your-safari-web-extension#Distribute-your-extension-for-beta-testing-in-macOS)

1. Expand the ZIP, move **Bypass Paywalls Clean for Safari.app** to **Applications**, and open it once. If macOS asks you to approve the download, follow Apple’s guidance for opening an app you trust. [Apple’s guide to opening downloaded apps](https://support.apple.com/en-us/102445)
2. In Safari, open **Settings → Advanced** and turn on **Show features for web developers**. Then open **Settings → Developer** and turn on **Allow unsigned extensions**. Safari resets this option when you quit. [Apple’s Safari setup guide](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension#Configure-Safari-in-macOS-to-run-unsigned-extensions)
3. In **Safari → Settings → Extensions**, enable **Bypass Paywalls Clean for Safari**.

## Sign your own build with a free Personal Team

A free Apple Account gives you a **Personal Team** in Xcode. You can use its **Apple Development** certificate to sign the app for use on your Mac and run it with **Allow unsigned extensions** turned off. Apple uses **Developer ID** for signed and notarized distribution outside the Mac App Store. [Apple’s account overview](https://developer.apple.com/help/account/basics/about-your-developer-account/) · [Apple’s distribution guide](https://developer.apple.com/documentation/safariservices/distributing-your-safari-web-extension)

1. Install Xcode and open it once to complete setup. Go to **Xcode → Settings → Accounts** and sign in with your Apple Account.
2. Select your **Personal Team**, then choose **Manage Certificates → + → Apple Development**. If you already have an Apple Development identity on this Mac, you can reuse it. [Apple’s Xcode signing guide](https://developer.apple.com/documentation/xcode/sharing-your-teams-signing-certificates)
3. In Terminal, run `security find-identity -v -p codesigning` and copy the 40-character hash next to your **Apple Development** identity.
4. From your repository clone, run the following with that hash. The explicit identity also switches an installed beta to your Personal Team build.

   ```sh
   BPC_SIGNING_IDENTITY='<Apple Development identity hash>' ./script/build_and_run.sh --install
   ```

5. In **Safari → Settings → Extensions**, enable the signed build and review any website access prompts. You can now turn off **Allow unsigned extensions**.

## Update the installed Safari extension

- **Downloaded beta.** Open the companion app from **Applications** and click **Open GitHub Releases…** (or visit [GitHub Releases](https://github.com/huseyinbal05/bypass-paywalls-clean-safari/releases)), download the new beta ZIP, and replace the app in **Applications**. Open the new app and check that the extension is enabled in Safari.
- **Personal Team build.** Open the companion app from **Applications** and click **Check for Updates…** (or choose **Check for Updates…** in its app menu). The app checks `Extension/` on this repository’s `main` branch using your existing Git credentials (HTTPS or SSH). When newer extension files are available, click **Update & Relaunch** to build with Xcode, re-sign with your existing Keychain identity, replace the app in **Applications**, and relaunch. The Safari extension itself remains App Sandboxed; only the companion host app runs unsandboxed so it can perform the update directly. If your installed app predates the in-app updater, install the [Personal Team build](#sign-your-own-build-with-a-free-personal-team) once to get it.

If Safari still shows the old version, quit and reopen Safari. For a downloaded beta, turn on **Allow unsigned extensions** again after reopening.

To update from a local repository clone (fetching `origin/main` for `Extension/` while using your local `App/` and `script/`), double-click [Update Safari Extension.command](Update%20Safari%20Extension.command) in Finder. For changes to the companion app or its updater scripts, pull the latest source into your clone and reinstall the [Personal Team build](#sign-your-own-build-with-a-free-personal-team).

## Install temporarily

1. In Safari, open **Settings → Advanced** and turn on **Show features for web developers**.
2. Open **Settings → Developer → Add Temporary Extension** and select the `Extension` folder.
3. Open a site you want to use with the extension. Click its toolbar icon and grant access to that site if prompted.
4. Use **Options** in the toolbar popup to enable or exclude sites. Some site rules can send the article URL to an outside service.

Safari removes temporary extensions after 24 hours or when it quits. [Apple’s installation guide](https://developer.apple.com/documentation/safariservices/building-and-testing-a-safari-web-extension)

## Build the macOS app

With Xcode installed, run this command to build an ad-hoc ZIP for a beta release.

```sh
BPC_SIGNING_IDENTITY=- ./script/build_and_run.sh --build-only
```

The script creates `build/Bypass Paywalls Clean for Safari.zip` for the build Mac’s architecture. Label the architecture when attaching it to a GitHub prerelease. To test it locally, expand the ZIP and follow the [beta install steps](#install-a-beta-build). [Apple’s packaging guide](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari)

For local development, run `./script/build_and_run.sh` to build and open a temporary app, or add `--install` to build from your working copy and install it in **Applications**.

## Import a Chrome release

To preview the latest upstream Chrome release directly from GitFlic, run:

```sh
python3 script/sync_upstream.py --fetch
```

You can also pass a local extracted folder or ZIP path instead of `--fetch`. Add `--apply` to import shared changes and advance the baseline. If you have the previous upstream ZIP or folder, pass `--merge --base "/path/to/previous"` to automatically 3-way merge non-overlapping edits on Safari-customized files. The script checks JavaScript syntax and runs the Safari tests in a temporary copy before applying anything. It also carries over a version-only manifest change while preserving the Safari manifest fields.

When the plan lists a file for review, compare it with the new upstream copy and edit the file under `Extension/` as needed. Then pass `--reviewed` for each reviewed path, relative to `Extension/`.

```sh
python3 script/sync_upstream.py --fetch --apply --reviewed background.js
```

Commit the extension changes and the updated baseline together. The [Sync Upstream Chrome Release](.github/workflows/sync-upstream.yml) GitHub Action also checks GitFlic daily and opens a pull request (or an issue if manual review is needed). Once merged into `main`, the companion app’s **Check for Updates…** button picks up the new version.

## Compare with a standalone userscript

1. From this project folder, run `python3 test/serve-network-fixture.py` in Terminal.
2. With the Safari port disabled, open [the local test page](http://localhost:8765/) in Safari. All three scripts should say **Loaded**. Leave your userscript manager enabled if you want to compare the two setups.
3. Enable the port, then open **Custom → Import file** from its toolbar popup and select [network-fixture-site.json](test/network-fixture-site.json). Grant the extension access to `localhost` from its toolbar icon if Safari asks.
4. Reload the test page. The green and blue scripts should say **Did not load** and the control script should still say **Loaded**. Only the control script should reach the server on the second reload.
5. Delete **Safari network test** from Custom and press **Control-C** in Terminal when finished.

The fixture binds to your Mac’s loopback interface. It tests request blocking and the regex translator without relying on a publisher’s page.

## Compatibility

- Safari applies bundled site rules when you grant website access. Standard Safari currently rejects some non-standard request header names (such as `X-Forwarded-For` and custom app headers). The extension tries the original names and drops rejected headers if WebKit refuses them, so sites that strictly require those headers (for example, some Googlebot rules like *The Washington Post*) currently only work in **Safari Technology Preview** until WebKit’s custom header fix ships in Safari. Some site rules also fetch articles from external services (such as `archive.today`), which requires Safari website access for those domains or **All Websites**. [Apple’s network rules documentation](https://developer.apple.com/documentation/safariservices/blocking-content-with-your-safari-web-extension) · [WebKit’s custom header fix](https://bugs.webkit.org/show_bug.cgi?id=290922)
- The same translator handles bundled, custom, and upstream network rules. It rewrites supported character classes and repetitions, and splits alternatives in blocking rules. Each rewrite keeps the original domain and resource scope.
- Safari registers the early site script at `document_start` for enabled sites that use it. Safari’s website access permissions and the extension’s site exclusions still apply. [Apple’s script compatibility notes](https://developer.apple.com/documentation/safariservices/assessing-your-safari-web-extension-s-browser-compatibility)
- **Options → Check updated sites** fetches the upstream rules from GitFlic. Enable **Check for online rule updates at startup** in Options to check automatically. **Clear updated sites** removes downloaded overrides and returns to the bundled rules. **Opt-in → Check for updates** checks for newer upstream releases by default when Safari grants access to GitFlic. Follow the [app update steps](#update-the-installed-safari-extension) to update the Safari app itself.
- The extension requests unlimited local storage because WebKit rejected saving a smaller site list under its standard quota during testing. Settings stay in Safari’s extension storage.
- The packaged app targets macOS. Verification on this Mac covers extension loading, the options interface, applying, clearing, and restoring session rules, and blocking real requests on the local test page.

Run the translator tests with `node --test test/safari-rule-translator.test.cjs`.
