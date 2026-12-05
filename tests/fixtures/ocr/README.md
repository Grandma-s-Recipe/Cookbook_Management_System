# OCR test pages (NFR-20, NFR-2)

Five of our own seed recipes, printed one per page from `forkful-ocr-test-pages.pdf`
and scanned, so the repo holds no copied text (BR-3).

| File | What it is |
| --- | --- |
| `recipe-N.txt` | Exactly the text printed on page N (1 Classic Pancakes, 2 Chocolate Chip Cookies, 3 Chicken Fried Rice, 4 Simple Crêpes, 5 Chicken and Sausage Jambalaya) |
| `recipe-N.jpg` (or `.png`) | Our scan of page N: printed at 100%, scanned at 300 DPI |
| `tesseract-output-N.txt` | What Tesseract read from a blurred, tilted copy of page N, misreads and all; used to test splitting real OCR text |

- `tests/ocr-accuracy.test.ts` runs Tesseract.js on each scan and checks at least 90% character accuracy (NFR-20) and the reading time (NFR-2). It's skipped until the scans are here.
- `tests/ocr.test.ts` checks that each page splits into its seed recipe (REQ-4.6, REQ-4.13).

If a page is reprinted or changed, update its `recipe-N.txt` to match exactly what's printed.
