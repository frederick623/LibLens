'use strict';

const { demangle } = require('./demangle');

const escapeText = text => text.replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ufeff]/g,
  c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

function render(result, filename) {
  const count = result.members.reduce((n, member) => n + member.symbols.length, 0);
  const lines = [`LibLens | ${escapeText(filename)}`,
    `${result.format} | ${count} named symbols` +
      (result.format === 'archive' ? ` | ${result.members.length} members` : ''),
    'Find: Ctrl/Cmd+F   |   Jump to symbol: Ctrl/Cmd+Shift+O   |   Browse: Explorer > Outline',
    '', 'KIND\tNAME\tBINDING\tSTATUS\tVALUE (HEX)\tSIZE (BYTES)', ...result.notes];
  for (const member of result.members) {
    if (member.name !== null) lines.push('', `MEMBER\t${escapeText(member.name)}`);
    for (const note of member.notes) lines.push(`Note: ${note}`);
    for (const s of member.symbols) {
      lines.push(`${s.kind.toUpperCase()}\t${escapeText(demangle(s.name))}\t${s.binding}\t${s.defined ? 'defined' : 'undefined'}\t${s.address}\t${s.size}`);
    }
  }
  return lines.join('\n');
}

module.exports = { render, escapeText };
