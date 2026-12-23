'use strict';

const vscode = require('vscode');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { randomUUID } = require('node:crypto');
const { escapeText } = require('./report');
const { registerPreview } = require('./preview');
const scheme = 'liblens';

function inspectFile(filename, token) {
  return new Promise((resolve, reject) => {
    if (token.isCancellationRequested) return resolve(null);
    const worker = new Worker(path.join(__dirname, 'worker.js'), { workerData: filename });
    const cancel = token.onCancellationRequested(() => { resolve(null); void worker.terminate(); });
    worker.once('message', msg => msg.error ? reject(new Error(msg.error)) : resolve(msg.text));
    worker.once('error', reject);
    worker.once('exit', code => {
      cancel.dispose();
      reject(new Error(`Inspection worker stopped before returning a report (exit ${code}).`));
    });
  });
}

function outline(doc, token) {
  const symbols = [];
  let member;
  for (let i = 5; i < doc.lineCount && !token.isCancellationRequested; i++) {
    const line = doc.lineAt(i);
    const [kind, name, binding, status, value, size] = line.text.split('\t');
    if (kind === 'MEMBER') {
      if (member) member.range = member.range.union(doc.lineAt(i - 1).range);
      member = new vscode.DocumentSymbol(name, 'Archive member', vscode.SymbolKind.Module, line.range, line.range);
      symbols.push(member);
    } else if (size !== undefined) {
      const icon = kind === 'FUNCTION' ? vscode.SymbolKind.Function :
        kind === 'FILE' ? vscode.SymbolKind.File : vscode.SymbolKind.Variable;
      (member ? member.children : symbols).push(new vscode.DocumentSymbol(name,
        `${kind} | ${binding} ${status} | ${value} | ${size} bytes`, icon, line.range, line.range));
    }
  }
  if (member) member.range = member.range.union(doc.lineAt(doc.lineCount - 1).range);
  return symbols;
}

function activate(context) {
  const reports = new Map();
  context.subscriptions.push(
    registerPreview(inspectFile),
    vscode.workspace.registerTextDocumentContentProvider(scheme, {
      provideTextDocumentContent: uri => reports.get(uri.toString()) ??
        'This LibLens snapshot has expired. Run LibLens: Inspect Library to inspect the file again.'
    }),
    vscode.workspace.onDidCloseTextDocument(doc => reports.delete(doc.uri.toString())),
    vscode.languages.registerDocumentSymbolProvider({ scheme }, { provideDocumentSymbols: outline }),
    vscode.commands.registerCommand('liblens.inspect', async uri => {
      let key;
      try {
        if (!uri) [uri] = await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: 'Inspect library' }) || [];
        if (!uri) return;
        if (uri.scheme !== 'file') throw new Error('Select a file on the extension host filesystem.');
        const name = escapeText(path.basename(uri.fsPath));
        const text = await vscode.window.withProgress({
          location: vscode.ProgressLocation.Notification, title: `LibLens: Reading ${name}`, cancellable: true
        }, (_p, token) => inspectFile(uri.fsPath, token));
        if (text === null) return;
        const report = vscode.Uri.from({ scheme, path: `/${name}.symbols.txt`, query: randomUUID() });
        key = report.toString();
        reports.set(key, text);
        const doc = await vscode.workspace.openTextDocument(report);
        await vscode.window.showTextDocument(doc, { preview: false });
        return report;
      } catch (err) {
        if (key) reports.delete(key);
        void vscode.window.showErrorMessage(`LibLens: ${escapeText(err.message)}`);
      }
    })
  );
}

module.exports = { activate };
