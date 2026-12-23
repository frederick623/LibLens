'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { inspect } = require('../src/inspect');
const { demangle } = require('../src/demangle');
const { render } = require('../src/report');
const { previewPage } = require('../src/preview');

test('real C++ symbols demangle in report and preview', () => {
  const result = inspect(readFileSync(join(__dirname, 'fixtures', 'libcpp.so')));
  const raw = new Set(result.members[0].symbols.map(s => s.name));
  const report = render(result, 'libcpp.so'), html = previewPage(report);
  const prefix = 'mag::FreeDataIndex::CustomerAccountTypes::';
  for (const [encoded, name] of [
    ['_ZN3magL11SIZE_T_NULLE', 'mag::SIZE_T_NULL'],
    ['_ZN3mag13FreeDataIndex20CustomerAccountTypesL6ClientE', prefix + 'Client'],
    ['_ZN3mag13FreeDataIndex20CustomerAccountTypesL9NotClientE', prefix + 'NotClient'],
    ['_ZN3mag13FreeDataIndex20CustomerAccountTypesL17LiquidityProviderE', prefix + 'LiquidityProvider'],
    ['_ZN3mag4readEi', 'mag::read(int)'],
    ['_ZN3mag4readEd', 'mag::read(double)']
  ]) {
    assert.ok(raw.has(encoded), encoded);
    assert.equal(demangle(encoded), name);
    assert.ok(report.includes('\t' + name + '\t'));
    assert.ok(html.includes(`<td>${name}</td>`));
  }
});

// Golden spellings from llvm-cxxfilt 19.1.5; the tests need no external tool.
const requestedTemplates = [
  ['_ZNKSt19basic_ostringstreamIcSt11char_traitsIcESaIcEE5rdbufEv',
    'std::basic_ostringstream<char, std::char_traits<char>, std::allocator<char>>::rdbuf() const'],
  ['_ZNSt10unique_ptrIN3mag5tools14LogInformationESt14default_deleteIS2_EED1Ev',
    'std::unique_ptr<mag::tools::LogInformation, std::default_delete<mag::tools::LogInformation>>::~unique_ptr()']
];

for (const [encoded, expected] of [
  ...requestedTemplates,
  ['_ZNKSt19basic_ostringstreamIwSt11char_traitsIwESaIwEE3strEv',
    'std::basic_ostringstream<wchar_t, std::char_traits<wchar_t>, std::allocator<wchar_t>>::str() const'],
  ['_ZNSt10unique_ptrIN3app6WidgetESt14default_deleteIS1_EED2Ev',
    'std::unique_ptr<app::Widget, std::default_delete<app::Widget>>::~unique_ptr()'],
  ['_ZN3app3BoxIiED1Ev', 'app::Box<int>::~Box()'],
  ['_ZN3BoxIN3app4ItemES1_S1_E3getEv', 'Box<app::Item, app::Item, app::Item>::get()'],
  ['_ZN1a1b1c1d1e1f1g1h1i1j1k1l4takeES_S0_SA_',
    'a::b::c::d::e::f::g::h::i::j::k::l::take(a, a::b, a::b::c::d::e::f::g::h::i::j::k::l)']
]) {
  test(`demangles ${encoded}`, () => assert.equal(demangle(encoded), expected));
}

test('report preserves template names and preview escapes their brackets', () => {
  const symbols = requestedTemplates.map(([name]) => ({
    name, kind: 'function', binding: 'global', defined: true, address: '0x10', size: 4
  }));
  const report = render({ format: 'ELF', notes: [], members: [{ name: null, notes: [], symbols }] }, 'templates.so');
  const html = previewPage(report);
  for (const [, expected] of requestedTemplates) {
    assert.ok(report.includes(`\t${expected}\t`), expected);
    const escaped = expected.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    assert.ok(html.includes(`<td>${escaped}</td>`), escaped);
    assert.ok(!html.includes(expected), expected);
  }
});

test('malformed template names stay unchanged', () => {
  for (const encoded of [
    '_ZN3BoxIN3app4ItemES2_E3getEv', // one past the last substitution
    '_ZN3BoxIN3app4ItemES1E3getEv', // missing substitution terminator
    '_ZN3app3BoxIi3getEv', // missing template terminator
    '_ZN3app3BoxIiED1Ei' // destructor with a parameter
  ]) {
    assert.equal(demangle(encoded), encoded);
  }
});

test('compact template substitutions exceeding the output limit stay unchanged', () => {
  // S1_ repeats app::<64-character identifier>; the expanded name is 9,169 characters.
  const encoded = `_ZN3BoxIN3app64${'X'.repeat(64)}E${'S1_'.repeat(128)}E3getEv`;
  assert.equal(demangle(encoded), encoded);
});

test('unknown, incomplete and unsupported names stay unchanged', () => {
  for (const s of ['printf', '?read@@YAHH@Z', '_ZN3mag4read', '_Z3addIiET_S0_S0_']) {
    assert.equal(demangle(s), s);
  }
});

test('35,001 distinct qualified functions retain their names and parameter types', () => {
  for (let i = 0; i <= 35000; i++) {
    const n = 'fn' + i;
    assert.equal(demangle(`_ZN3mag${n.length}${n}EPKc`), `mag::${n}(char const*)`);
  }
});
