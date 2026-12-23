'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const vscode = require('vscode');

async function assertDefaultPreview(file) {
  const uri = vscode.Uri.file(path.join(__dirname, 'fixtures', file));
  const expected = uri.toString();
  const activeTab = () => vscode.window.tabGroups.activeTabGroup.activeTab;
  let poll, timeout;
  let opened = false;
  try {
    // The open command and the extension host's tab snapshot can settle independently.
    const preview = new Promise(resolve => {
      poll = setInterval(() => {
        if (!opened) return;
        const tab = activeTab();
        if (tab?.input instanceof vscode.TabInputCustom &&
            tab.input.viewType === 'liblens.preview' &&
            tab.input.uri.toString() === expected && tab.isPreview === true) resolve();
      }, 50);
    });
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => {
        const tab = activeTab();
        reject(new assert.AssertionError({
          message: `Expected vscode.open to show ${expected} in a liblens.preview preview tab; ` +
            `active=${tab?.label}, viewType=${tab?.input?.viewType}, ` +
            `resource=${tab?.input?.uri}, isPreview=${tab?.isPreview}`
        }));
      }, 10000);
    });
    await Promise.race([
      vscode.commands.executeCommand('vscode.open', uri, { preview: true }).then(() => {
        opened = true;
        return preview;
      }),
      deadline
    ]);
  } finally {
    clearInterval(poll);
    clearTimeout(timeout);
  }
}

exports.run = async function () {
  for (const file of ['libstripped.so', 'libprobe.so.1', 'libprobe.so.1.2', 'libmembers.a']) {
    await assertDefaultPreview(file);
  }

  for (const [file, sample] of [['libmembers.a', 'fixture_extra'], ['libprobe.so.1.2', 'local_increment'], ['libstripped.so', 'fixture_call'], ['libcpp.so', 'mag::read(int)']]) {
    const uri = vscode.Uri.file(path.join(__dirname, 'fixtures', file));
    const report = await vscode.commands.executeCommand('liblens.inspect', uri);
    assert.equal(report?.scheme, 'liblens', `opening ${file}`);
    const doc = await vscode.workspace.openTextDocument(report);
    assert.ok(doc.getText().includes(sample));
    if (file === 'libstripped.so') assert.match(doc.getText(), /possibly stripped/);
    const outline = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', report);
    const rows = file.endsWith('.a') ? outline.find(x => x.name === 'extra_member_with_a_long_name.o').children : outline;
    assert.equal(rows.find(x => x.name === sample).kind, vscode.SymbolKind.Function);
  }
  console.log('LibLens extension-host reports and outlines passed.');
};
