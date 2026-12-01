<p align="center">
  <img src="docs/images/banner.svg" alt="KDP Editor — write, typeset and publish your book on your own computer" width="100%" />
</p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a>
</p>

# KDP Editor

**A local-first writing and publishing studio for novelists.** Start a new book or import the manuscript you are already writing, edit it in a clean book-style editor, check it against Amazon KDP rules, and export a professionally typeset **print PDF, Word document, EPUB e-book or Markdown file** — with page sizes, designs, drop caps, running headers and page numbers chosen at export time.

Everything runs on your own computer. Your manuscript is never uploaded anywhere.

<p align="center">
  <img src="docs/images/workflow.svg" alt="Workflow: start or import, write, check, export" width="100%" />
</p>

## Highlights

| Feature | What it does |
|---|---|
| **Import what you already have** | Word (`.docx` and legacy `.doc`), PDF, EPUB, Markdown and plain text. Chapters are detected automatically; PDF imports remove page numbers, running headers and the printed contents page. |
| **Markdown without the symbols** | Paste or import Markdown and it appears as formatted text — no `#` or `**` in your manuscript. Export to Markdown when you want the marks back. |
| **A book-style editor** | Rich text, scene breaks, ornaments, poems, handwritten notes, text-message threads, footnotes, images and tables. A story board tracks status, POV, location and notes per chapter. |
| **Export the way publishers do** | Choose the file type, page size and design every time you export. Your manuscript stays the same; only the layout changes. |
| **15 page sizes** | All common KDP paperback trims (5 × 8, 5.5 × 8.5, 6 × 9 and more) plus 16:9, 4:3, 9:16 phone and A4. The inside margin grows with page count to meet KDP's gutter rules. |
| **6 designs** | Classic, Modern, Romance, Thriller, Fantasy and Literary — each with its own chapter openers, ornaments and fonts. |
| **See it before you save it** | A live page preview built from your real first chapter, drawn at the true paper ratio, plus a full page-by-page preview of the finished PDF. |
| **KDP checks** | Missing author or description, empty chapters, unsafe links and other issues are flagged before you publish, each with a one-click jump to fix it. |

## Screenshots

### Your bookshelf
Create a book, import a manuscript, or open one you are working on.

![Bookshelf](docs/images/bookshelf.jpg)

### The editor
A clean manuscript page on a parchment desk, with chapters on the left and tools on the right.

![Editor](docs/images/editor.jpg)

### Export window
Pick a file type, page size and design. The preview on the right uses your real text and shows the paper shape and margins.

![Export window](docs/images/export.jpg)

Switching to a 16:9 page changes the preview to a wide sheet:

![Export window with a 16:9 page](docs/images/export-16x9.jpg)

### Page preview
Every page exactly as it will print — chapter openers, drop caps, scene breaks and page numbers.

![Page preview](docs/images/page-preview.jpg)

### KDP checks and story board

| KDP checks | Story board |
|---|---|
| ![KDP checks](docs/images/kdp-check.jpg) | ![Story board](docs/images/board.jpg) |

## Quick start

You need [Node.js](https://nodejs.org/) 20 or newer.

```bash
git clone https://github.com/saerda8/kdp-editor.git
cd kdp-editor/apps/kdp-editor
npm install
npx playwright install chromium   # used to typeset PDFs
npm run dev
```

Open <http://127.0.0.1:5173/>. The command starts the editor and a small local service on port `4317` that converts Word/PDF files and typesets PDFs. Both only listen on your own computer.

## How exporting works

| Format | What you get |
|---|---|
| **PDF** | Print-ready interior: title page, copyright page, table of contents with real page numbers, mirrored margins, chapter openers, drop caps, running heads and folios. Typeset with [Paged.js](https://pagedjs.org/) in Chromium. |
| **Word (.docx)** | Editable manuscript with the same page size, margins, chapter titles, scene breaks, headers and page numbers. |
| **E-book (.epub)** | Reflowable EPUB with the chosen design, chapter openers and scene breaks; readers keep control of the text size. |
| **Markdown (.md)** | Plain text with `#`, `**` and `-` marks so it opens in any text editor. |

## Development

```bash
cd apps/kdp-editor
npm run typecheck                 # TypeScript
npm test -- --maxWorkers=2        # 1,000+ unit and component tests
npm run build                     # production build
npm run qa:toolbar                # browser checks of the editor toolbar
npm run qa:import                 # browser checks of importing
```

Project layout:

```text
apps/kdp-editor/
  src/        React app: editor, bookshelf, import, export, checks
  server/     local service: Word/PDF import, PDF typesetting
  tests/      Vitest tests
  scripts/    browser checks (Playwright)
docs/images/  README images
```

Built with React, TypeScript, Vite, Tiptap, Express, Paged.js, pdf.js, docx, mammoth and Playwright.

## Privacy

- Books are stored in your browser's local storage on this computer.
- The local service only accepts requests from this computer and never fetches outside resources while typesetting.
- Nothing is uploaded unless you choose to share an exported file yourself.

## License

[MIT](LICENSE) — free to use, modify and share, including in commercial projects. Please keep the copyright notice.
