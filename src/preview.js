'use strict';

const { createHash } = require('node:crypto');

const styles = `
body { color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); }
table { width: 100%; min-width: 62ch; table-layout: fixed; border-spacing: 0; }
th, td { padding: .25em .6em; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
thead th { position: sticky; top: 0; background: var(--vscode-editor-background, Canvas);
  border-bottom: 1px solid var(--vscode-panel-border, currentColor); }
th[scope="rowgroup"] { padding-top: .8em; background: var(--vscode-textBlockQuote-background); }
th:nth-child(2) { width: 35%; }
th:nth-child(5) { width: 18%; }
td:nth-child(2), td[colspan], th[scope="rowgroup"] { white-space: pre-wrap; }
td:nth-child(2), td:nth-child(n+5) { font-family: var(--vscode-editor-font-family, monospace); }
th:nth-child(n+5), td:nth-child(n+5) { text-align: right; font-variant-numeric: tabular-nums; }
`;
const styleHash = createHash('sha256').update(styles).digest('base64');
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, c => entities[c]);
}

function page(content) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${styleHash}'; base-uri 'none'; form-action 'none'">
<style>${styles}</style>
<title>LibLens preview</title></head>
<body><main>${content}</main></body></html>`;
}

function statusPage(message) {
  return page(`<p>${escapeHtml(message)}</p>`);
}

function previewPage(report) {
  // Skip render()'s four-line preamble and TSV header. Reuse the line array
  // for markup so even a large report needs no intermediate symbol model.
  const rows = report.split(/\r?\n/);
  let out = 0;
  let groupOpen = false;
  for (let i = 5; i < rows.length; i++) {
    const line = rows[i];
    if (!line) continue;
    if (line.startsWith('MEMBER\t')) {
      rows[out++] = `${groupOpen ? '</tbody>' : ''}<tbody><tr><th scope="rowgroup" colspan="6">${escapeHtml(line.slice(7))}</th></tr>`;
    } else {
      const fields = escapeHtml(line).split('\t');
      const cells = fields.length === 6
        ? `<td>${fields.join('</td><td>')}</td>`
        : `<td colspan="6">${fields.join('\t')}</td>`;
      rows[out++] = `${groupOpen ? '' : '<tbody>'}<tr>${cells}</tr>`;
    }
    groupOpen = true;
  }
  rows.length = out;
  return page(`<table aria-label="Library symbols"><thead><tr><th scope="col">Type</th><th scope="col">Name</th><th scope="col">Binding</th><th scope="col">State</th><th scope="col">Address</th><th scope="col">Size</th></tr></thead>${rows.join('')}${groupOpen ? '</tbody>' : ''}</table>`);
}

function registerPreview(inspectFile) {
  const vscode = require('vscode');
  return vscode.window.registerCustomEditorProvider('liblens.preview', {
    openCustomDocument(uri) {
      return { uri, dispose() {} };
    },

    async resolveCustomEditor({ uri }, panel, token) {
      if (token.isCancellationRequested) return;
      const { webview } = panel;
      webview.options = { enableScripts: false, localResourceRoots: [] };
      if (uri.scheme !== 'file') {
        webview.html = statusPage('Only files on the extension host filesystem can be previewed.');
        return;
      }

      const source = new vscode.CancellationTokenSource();
      const onClose = panel.onDidDispose(() => source.cancel());
      const onCancel = token.onCancellationRequested(() => source.cancel());
      try {
        webview.html = statusPage('Reading library symbols…');
        const report = await inspectFile(uri.fsPath, source.token);
        if (source.token.isCancellationRequested || token.isCancellationRequested) return;
        if (report === null) {
          webview.html = statusPage('Inspection canceled.');
          return;
        }
        webview.html = previewPage(report);
      } catch (err) {
        if (!source.token.isCancellationRequested && !token.isCancellationRequested) {
          webview.html = statusPage(`Could not inspect the library: ${err instanceof Error ? err.message : String(err)}`);
        }
      } finally {
        onCancel.dispose();
        onClose.dispose();
        source.dispose();
      }
    }
  }, { webviewOptions: { enableFindWidget: true } });
}

module.exports = { registerPreview, previewPage };
