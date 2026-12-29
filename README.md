# Papercut

A private PDF workspace: read, take notes, compress, merge and extract. It comes as a **web app** and a **macOS app**. All work happens on your own device. Your PDFs and notes are never uploaded.

![Notes in the Mac app](docs/mac-notes.png)

## What it does

| | Web | Mac |
|---|---|---|
| Read long PDFs: search, contents, thumbnails, zoom, single page, full screen, password-protected files | yes | yes |
| Highlight, underline, strike through, comment, sticky notes, text boxes, drawing, shapes | yes | yes |
| Threads of replies, filters by type and colour, undo and redo | yes | yes |
| Save an annotated copy that other PDF readers understand | yes | yes |
| Move notes between the two apps (same JSON file) | yes | yes |
| Turn a Google Drive link into one that opens directly in the browser | yes | yes |
| Compress without touching quality, with a full list of what was removed | yes | yes |
| Merge, extract, reorder, repeat, remove and split pages | yes | yes |
| Library of recent documents | in the browser | in a folder on the Mac |
| Backup and restore in one file | yes | no: copy the folder below |
| Works offline | after the first visit | always |

### Compression

The default mode never lowers quality. It drops data that nothing in the file uses, merges identical copies and packs data tighter. *Maximum* also removes metadata, embedded thumbnails and private editor data, and each has its own checkbox.

- **Before:** you see the actual values that would go, such as the title, author and dates, with their sizes.
- **After:** a report lists what was *removed for good*, what was *repacked with nothing lost*, and what was *kept and checked*. Anything Papercut can't name is listed as "unidentified object".
- **Check:** the result is reopened and compared with the original (pages, text, links, bookmarks and how pages look) before you can save it.
- If the file can't be made smaller, Papercut says so and offers no download.

Scans and photo-heavy PDFs usually shrink very little, because their images are already compressed and Papercut leaves them alone.

![A compression report](docs/mac-compress.png)

### Google Drive

Copy the link of the **file**, not the folder: Share → Get link. Papercut turns it into a direct link that opens in a browser tab, using the Google account you are signed in to there. Papercut itself never signs in to Google or downloads from Drive.

To annotate or edit that PDF, save it from the tab and drop it into Papercut. Google decides what the direct link does: it may download the file, ask you to sign in, or show a warning page for large files.

## Put the web app online

The web app is a folder of static files, so GitHub Pages can host it for free, with no server of yours running. GitHub serves the app's code and never receives your documents.

On GitHub's free plan the repository must be public, so anyone can see the code.

1. Sign in, then create the repository from this folder:

   ```sh
   gh auth login
   cd path/to/pdf_app
   git init -b main
   git add .
   git status        # look through the list before you commit
   git commit -m "Papercut"
   gh repo create papercut --public --source . --remote origin
   ```

2. Tell GitHub Pages to publish from GitHub Actions. On the website this is Settings → Pages → Source → GitHub Actions. As a command:

   ```sh
   gh api -X POST "repos/{owner}/{repo}/pages" -f build_type=workflow
   ```

3. Push. This starts the workflow in `.github/workflows/pages.yml`, which tests, builds and publishes:

   ```sh
   git push -u origin main
   gh run watch
   ```

The app is then at `https://USERNAME.github.io/papercut/`. Every later push to `main` publishes again, but only if the tests pass.

**To keep the code private,** use Cloudflare Pages or Netlify instead. Set the base directory to `web`, the build command to `npm run build` and the output folder to `dist` (`web/dist` if it asks for a path from the top of the repository).

**Choose the address once.** The library belongs to one browser at one address. If you move the app, save a backup in Settings first and restore it at the new address.

## Install the Mac app

Needs an Apple silicon Mac with macOS 15 or later.

```sh
npm --prefix web ci       # once, for the fonts
scripts/build-mac.sh
```

This makes `build/Papercut.app`. Drag it to Applications. To open PDFs from Finder, right-click one and choose Open With → Papercut.

The app is signed only for the Mac that built it. Giving it to other people without security warnings needs a paid Apple Developer account.

## Where your data lives

- **Web:** in this browser's storage (IndexedDB). It doesn't sync to other devices or browsers. Clearing site data erases it, and Safari may erase it after about a week without a visit unless Papercut is added to the Dock or Home Screen. If storage runs out, Papercut keeps your notes and asks for the PDF again next time. Use Settings → Save a backup.
- **Mac:** in `~/Library/Application Support/Papercut`. Copy that folder to back it up.
- Settings in both apps can delete everything. Your original files are never changed or deleted.
- Papercut has no analytics and no accounts. The web page's security policy only lets it load from its own address. Scripts inside PDFs are never run.

## Known limits

- The largest file the PDF engine accepts is 512 MB. Memory may run out sooner in a browser.
- Password-protected PDFs can be read, but not compressed, merged or extracted.
- Rewriting a digitally signed PDF breaks its signature. Papercut warns you first.
- Extracting or merging keeps links and bookmarks that point to kept pages.
- If the engine can't take a file, merging and extracting fall back to another library (pdf-lib on the web, PDFKit on the Mac). The result says so, and may lose bookmarks and links.
- There is no text recognition (OCR), so scanned pages can't be searched.
- On the Mac, pinching doesn't zoom, because Blood's window system doesn't report it. Hold ⌘ and scroll, or press + and −.
- Notes don't sync by themselves. Move them with export and import.
- Blood, the language of the engine and the Mac app, is pre-alpha. The version is pinned to 0.0.26, and an update may break the build.

## Development

```
core/      PDF and notes logic in Blood, shared by both apps
wasm/      the same logic compiled for the browser
mac/       the macOS app in Blood, with a small PDFKit bridge in Objective-C
web/       the web app in TypeScript and React
fixtures/  generated PDFs for the tests
scripts/   build and test scripts
docs/      notes on working with Blood
```

**Web app** (Node 24 or later). The compiled engine is included, so Blood isn't needed:

```sh
cd web
npm ci
npm run dev                  # run it while working
npm run build                # finished files in web/dist
npm test                     # unit tests; needs qpdf and poppler
npx playwright install chromium webkit   # once
npm run e2e                  # tests in Chromium and WebKit, against the finished build
npm run fixtures             # make the test PDFs again
```

**Engine and Mac app**. These need [Blood](https://github.com/anomalyco/blood) 0.0.26 on your PATH and Xcode's command line tools. Rebuilding the browser engine also needs `brew install llvm lld`:

```sh
blood check core             # also: wasm, mac
blood lint core              # also: wasm, mac
blood test core
scripts/build-wasm.sh        # rebuilds web/src/engine/papercut.wasm
scripts/build-mac.sh         # builds build/Papercut.app
scripts/test-mac.sh          # drives the Mac app off screen and saves screenshots
```

After changing `core/`, run `scripts/build-wasm.sh`, or the web app keeps using the old engine.

See [docs/blood-notes.md](docs/blood-notes.md) for what was learned about Blood.

## Status

Version 0.1.0. Everything in the table above works and is covered by automated tests, except the points below, which need a person:

**In Safari** (the tests use WebKit, which is close to Safari but not the same)
- [ ] Open a PDF, highlight a line, reload: the highlight is still there.
- [ ] Compress a PDF and save it. Open the saved file in Preview.
- [ ] After one visit, turn Wi-Fi off and reload: the app still opens.
- [ ] File → Add to Dock, then open Papercut from the Dock.

**In the Mac app** (the tests run without a visible window)
- [ ] Scroll with the trackpad, and zoom by holding ⌘ while scrolling.
- [ ] Drop a PDF from Finder onto the window.
- [ ] Use ⌘F and ⌘Z, and go in and out of full screen.
- [ ] Save an annotated copy through the save panel and open it in Preview.

The publishing workflow has not run yet, because that needs the GitHub repository.

## Credits

[Blood](https://github.com/anomalyco/blood) and its `pdf` and `ui` packages, [PDF.js](https://mozilla.github.io/pdf.js/), [pdf-lib (Cantoo fork)](https://github.com/cantoo-scribe/pdf-lib), React, Lucide icons, and the fonts IBM Plex Mono and Anton (SIL Open Font License).
