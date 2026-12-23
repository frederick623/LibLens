'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { render } = require('../src/report');
const { previewPage } = require('../src/preview');
const { createHash } = require('node:crypto');

test('successful preview shows only escaped report rows, including archive and member diagnostics', () => {
  const report = render({
    format: 'archive',
    notes: ['Skipped <unknown> member'],
    members: [{
      name: 'a&b.o',
      notes: ['Missing "type" & size'],
      symbols: [{ kind: 'function', name: "f<'T'>", binding: 'global', defined: true, address: '0x10', size: 8 }]
    }]
  }, 'example.a');

  const html = previewPage(report);
  const body = html.match(/<body>([\s\S]*)<\/body>/)[1];
  assert.ok(body.startsWith('<main><table aria-label="Library symbols"><thead>'));
  assert.deepEqual([...body.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(m => m[1]),
    ['Type', 'Name', 'Binding', 'State', 'Address', 'Size']);
  assert.ok(body.includes('<td colspan="6">Skipped &lt;unknown&gt; member</td>'));
  assert.ok(body.includes('</tbody><tbody><tr><th scope="rowgroup" colspan="6">a&amp;b.o</th></tr>'));
  assert.ok(body.includes('<td colspan="6">Note: Missing &quot;type&quot; &amp; size</td>'));
  assert.ok(body.includes('<td>FUNCTION</td><td>f&lt;&#39;T&#39;&gt;</td><td>global</td><td>defined</td><td>0x10</td><td>8</td>'));
  assert.doesNotMatch(body, /LibLens \||Find:|example\.a|named symbols/);
  const hash = createHash('sha256').update(html.match(/<style>([\s\S]*?)<\/style>/)[1]).digest('base64');
  assert.ok(html.includes(`default-src 'none'; style-src 'sha256-${hash}'`));
});

test('large preview retains all rows for native Find, including the last symbol', () => {
  const symbols = Array.from({ length: 35001 }, (_, i) => ({
    kind: 'function', name: `read_${i}`, binding: 'local', defined: true, address: '0x10', size: '8'
  }));
  const html = previewPage(render({ format: 'ELF', notes: [], members: [{ name: null, notes: [], symbols }] }, 'large.so'));
  assert.equal(html.split('<tr><td>FUNCTION</td>').length - 1, symbols.length);
  assert.ok(html.includes('<td>read_35000</td>'));
});
