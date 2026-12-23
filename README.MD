# LibLens 1.4.0

LibLens lets you browse functions and symbols in ELF libraries and static archives without loading or executing them.

## Install

In desktop VS Code 1.85 or newer, choose **Extensions > ... > Install from VSIX** and select the package, or run:

```shell
code --install-extension liblens-1.4.0.vsix
```

## Browse a library

Click a `.so`, `.so.1`, `.so.1.2`, or `.a` file in Explorer to open a read-only symbol table. Each row shows **Type**, **Name**, **Binding**, **State**, **Address** (hex), and **Size** (bytes). Archive members have their own group headings. Use **Find** (`Ctrl+F` / `Cmd+F`) to search the entire table, including member names. VS Code's theme and preview-tab preferences apply. If another editor opens instead, choose **Reopen Editor With > LibLens Symbol Preview**.

For a text report, right-click the file and choose **LibLens: Inspect Library**, or run the same command from the Command Palette to pick a file. Use **Find** to search the report or **Go to Symbol in Editor** (`Ctrl+Shift+O` / `Cmd+Shift+O`) to jump to a name. The **Outline** view groups symbols by archive member and marks functions with a distinct icon.

Undefined symbols are references, not implementations. Symbol values in archive objects may be section-relative; sizes are in decimal bytes. Reports are snapshots: inspect the library again after a rebuild.

## Supported files and limits

LibLens reads regular and dynamic section-based ELF symbol tables (32- or 64-bit, either byte order) and GNU/BSD `ar` archives containing ELF members. If the regular table is stripped, available dynamic symbols remain visible. Missing names cannot be reconstructed.

The preview, text report, and Outline show qualified C++ names such as `mag::SIZE_T_NULL` and signatures such as `mag::read(int)` when recognized. The bundled Itanium ABI demangler works on Windows without a toolchain or per-symbol processes. It expands nested class templates with type arguments and resolves references to previously encoded types, including repeated types in `std::unique_ptr` deleters. Member qualifiers and destructor names are preserved. Unsupported encodings (including function templates, non-type template arguments, operators, and MSVC names) and names that exceed the parser's limits appear unchanged.

Sectionless ELF files, thin archives, LLVM bitcode, and non-ELF objects do not yield symbols. Inspection limits include 256 MiB per file, 100,000 symbol table entries before deduplication, and 8 MiB of symbol names.

Only files on the extension host filesystem are supported. LibLens opens them read-only and never extracts archive members. It requires no npm dependencies, `nm`, `readelf`, shell commands, or platform-specific loaders at runtime.

## Run from source

Open the project folder in VS Code and press **F5** (**Run LibLens**). In the development window, click `libprobe.so.1.2` or `libmembers.a` to try the preview.

Run the parser tests with `npm test` (Node.js 18+). Fixture build details are in `test/fixtures/BUILD.txt` and `test/fixtures/generate.py`. To rebuild the VSIX, put the VS Code packaging CLI (`@vscode/vsce`) on `PATH` and run `npm run package`.
