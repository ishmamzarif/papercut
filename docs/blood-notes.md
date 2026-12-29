# Notes on working with Blood

For anyone changing `core/`, `wasm/` or `mac/`. Everything here was seen with Blood 0.0.26. Blood is pre-alpha, so check these again after an update.

## What Blood does here

| Part | Blood | Something else, and why |
|---|---|---|
| Compress, merge, extract, save annotations | all of it | |
| Drive links, page ranges, the notes format | all of it | |
| Drawing pages, text selection, search | | PDF.js on the web and PDFKit on the Mac: Blood's `pdf` package can't draw pages |
| Reading password-protected files | | same: the `pdf` package has no decryption |
| Web interface | | TypeScript and React |
| Mac interface | all of it, with the `ui` package | an Objective-C bridge to PDFKit, `mac/shim/papercut_mac.m` |

`core/` uses Blood's `pdf` package to parse files but has its own writer. The package's writer makes a new catalog, which loses bookmarks, forms and named links.

## Limits that shaped the design

- **The parser** stops at 512 MB per file, 2,000,000 objects, 64 levels of nesting and 128 MB for one unpacked stream. Papercut reports these as errors, or leaves the stream as it was.
- **WebAssembly builds** need Homebrew's `llvm` and `lld`, because Apple's Clang can't target wasm. `scripts/build-wasm.sh` sets the paths. The compiled file is kept in the repository so that publishing never needs a Blood compiler.
- **Cancelling** a job in the browser ends the Web Worker. That also gives its memory back, because WebAssembly memory can't shrink.
- **Trackpad pinch** isn't reported by `ui`. Zoom is ⌘ and scroll.
- **Opening files from Finder and dropping files** go through the Objective-C bridge, which leaves the paths in an inbox that the main loop reads.

## Language points that cost time

- `'x'` literals are numbers. `std.text.Char` must be built: `std.text.Char('0')`. `str.push` takes a `str`.
- `str` has no `+`. Use `"$a$b"`.
- A closure that captures something can't be stored with `let`. Pass it directly.
- A call takes one trailing closure block. Pass any others as arguments.
- Tuples of float literals need a constant with a type.
- `[a].view_of()` needs a `Vec`.
- Moving a value into an enum case uses it up. `.clone()` it first if it is needed again.
- `std.sys.Stdio` has `eprintln` but no `println`. Directories are read with `Fs.list`.

## Points about `ui`

- Text nodes don't draw a background or border. Wrap them in a row or column.
- Text in a box more than about 2.2 times its font size sits at the top. Buttons use vertical padding instead of height.
- Dialogs, menus and notices must be children of one stack at the root, or they land in the wrong corner.
- A placeholder is drawn in the field's own colour, so the colour depends on whether the field is empty.
- Font weights need PostScript names, such as `IBMPlexMono-SemiBold`.
- `paint_rect` and `paint_text` only work before a node's first child.
- Windows and off-screen drawing give the same pixels when the fonts are bundled. That is why `scripts/test-mac.sh` can test the real interface without a window.

## Lint rules that are switched off

`blood-lint.json` allows six rules for the whole project:

- `silent_catch`, `empty_catch_swallow`, `silent_try_discard`: PDFs are often slightly broken. An unreadable optional part is treated as missing on purpose, so that one bad bookmark doesn't stop a merge. Failures that affect the result are still reported.
- `bool_param_flag`, `swappable_str_params`, `large_copy_struct`: matters of style, where the suggested change made the code longer and no clearer.

## Checked with a large file

A 109 MB, 600-page PDF of images, on the Apple silicon Mac used for development:

| | Mac app | Web, in Chromium |
|---|---|---|
| Open | 0.2 s | 0.3 s |
| List what is inside | 0.07 s | 0.3 s |
| Compress, then compare with the original | 2.2 s | 21 s |
| Write all 600 pages to a new file | 0.2 s | not measured |

Try it with your own file: `scripts/test-mac.sh build/mac-selftest path/to/big.pdf`.
