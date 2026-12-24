# Third-party notices

Third-party components keep their own licenses, included next to them:
pdf.js and Readability (Apache-2.0), Mermaid (MIT) in extension/lib/vendor/,
and the OpenDyslexic, Lexend, Literata and Atkinson Hyperlegible fonts (SIL OFL 1.1).

## Libraries

| Component | Location | License |
|---|---|---|
| [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438 | `extension/lib/vendor/pdfjs/` | Apache-2.0 (`LICENSE`) |
| [Readability](https://github.com/mozilla/readability) 0.6.0 | `extension/lib/vendor/readability/` | Apache-2.0 (`LICENSE.md`) |
| [Mermaid](https://github.com/mermaid-js/mermaid) 12.3.0 | `extension/lib/vendor/mermaid/` | MIT (`LICENSE`) |
| [Gradle wrapper](https://github.com/gradle/gradle) | `android/gradlew`, `android/gradlew.bat`, `android/gradle/wrapper/` | Apache-2.0 |

### Bundled with pdf.js

| Component | Location (in `extension/lib/vendor/pdfjs/`) | License |
|---|---|---|
| Foxit fonts (PDFium) | `standard_fonts/Foxit*.pfb` | BSD-3-Clause (`LICENSE_FOXIT`) |
| [Liberation Sans](https://github.com/liberationfonts/liberation-fonts) 2.1.5 | `standard_fonts/LiberationSans-*.ttf` | SIL OFL 1.1 (`LICENSE_LIBERATION`) |
| JBIG2 decoder (PDFium) | `wasm/jbig2.wasm` | BSD-3-Clause and Apache-2.0 (`LICENSE_JBIG2`, `LICENSE_PDFJS_JBIG2`) |
| OpenJPEG | `wasm/openjpeg.wasm` | BSD-2-Clause (`LICENSE_OPENJPEG`, `LICENSE_PDFJS_OPENJPEG`) |
| qcms | `wasm/qcms_bg.wasm` | MIT (`LICENSE_QCMS`, `LICENSE_PDFJS_QCMS`) |
| CGATS001Compat-v2-micro ICC profile | `iccs/` | CC0-1.0 (`LICENSE`) |

The Liberation Sans files replace the 1.07.4 ones shipped with pdf.js, which are under the GPL v2 with exceptions.

### Bundled in `mermaid.min.js`

- [elkjs](https://github.com/kieler/elkjs), the JavaScript build of the [Eclipse Layout Kernel](https://github.com/eclipse-elk/elk): EPL-2.0 (offered as `EPL-2.0 OR GPL-3.0-or-later`). It is included unmodified, as distributed with Mermaid. The source code is available at the links above, and the license text at <https://www.eclipse.org/legal/epl-2.0/>.
- [DOMPurify](https://github.com/cure53/DOMPurify): used under Apache-2.0 (offered as `MPL-2.0 OR Apache-2.0`).
- Mermaid's other dependencies, such as D3, Cytoscape.js, KaTeX and Chevrotain, are under permissive licenses (MIT, ISC, BSD-3-Clause and Apache-2.0).

## Fonts

All under the SIL Open Font License 1.1.

| Font | Location | License text |
|---|---|---|
| OpenDyslexic | `extension/fonts/opendyslexic/` | `OFL.txt` |
| Literata | `extension/fonts/literata/` | `OFL.txt` |
| OpenDyslexic and Literata (Android) | `android/app/src/main/res/font/` | `android/FONT-OFL.txt`, `android/FONT-LITERATA-OFL.txt` |
| OpenDyslexic, Atkinson Hyperlegible, Lexend and Literata (UI kit) | `.claude/skills/sinapse-ui/assets/fonts/` | `OFL.txt`, `NOTICE.txt` |
