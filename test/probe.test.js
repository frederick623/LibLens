const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { inspect } = require('../src/inspect');

const fixture = name => readFileSync(join(__dirname, 'fixtures', name));

function readGroups(file, archive) {
  const parsed = inspect(fixture(file));
  const result = { archive: parsed.format === 'archive', groups: parsed.members, notes: parsed.notes };
  assert.equal(result.archive, archive);
  assert.ok(Array.isArray(result.notes));
  assert.ok(Array.isArray(result.groups));
  if (!archive) assert.equal(result.groups.length, 1);
  for (const group of result.groups) {
    assert.ok(Object.hasOwn(group, 'name'));
    assert.ok(Array.isArray(group.notes));
    assert.ok(Array.isArray(group.symbols));
  }
  return result;
}

function symbol(group, name) {
  const found = group.symbols.find(s => s.name === name);
  assert.ok(found, `missing symbol ${name}`);
  for (const key of ['kind', 'binding', 'defined', 'address', 'size']) {
    assert.ok(Object.hasOwn(found, key), `${name} lacks ${key}`);
  }
  return found;
}

function checkExportsAndImport(group) {
  const fn = symbol(group, 'fixture_call');
  assert.equal(fn.kind, 'function');
  assert.equal(fn.defined, true);
  assert.match(fn.binding, /global/i);
  assert.ok(Number(fn.size) > 0);

  const data = symbol(group, 'fixture_data');
  assert.match(data.kind, /data|object/i);
  assert.equal(data.defined, true);
  assert.equal(Number(data.size), 4);
  assert.equal(symbol(group, 'fixture_import').defined, false);
}

for (const file of ['libprobe.so.1', 'libprobe.so.1.2']) {
  test(`reads symbols from standalone ${file}`, () => {
    const [group] = readGroups(file, false).groups;
    checkExportsAndImport(group);
    assert.ok(Number(symbol(group, 'fixture_call').address) > 0);
    const local = symbol(group, 'local_increment');
    assert.equal(local.kind, 'function');
    assert.match(local.binding, /local/i);
  });
}

test('stripped library retains dynamic symbols and reports the missing full table', () => {
  const { groups: [group], notes } = readGroups('libstripped.so', false);
  checkExportsAndImport(group);
  assert.ok(!group.symbols.some(s => s.name === 'local_increment'));
  assert.match([...notes, ...group.notes].join('\n'), /strip|symtab|symbol table|dynamic symbols/i);
});

test('archive resolves the long member name and separates member symbols', () => {
  const { groups } = readGroups('libmembers.a', true);
  const longName = 'extra_member_with_a_long_name.o';
  assert.deepEqual(groups.map(g => g.name).sort(), [longName, 'probe.o']);
  const probe = groups.find(g => g.name === 'probe.o');
  const extra = groups.find(g => g.name === longName);
  checkExportsAndImport(probe);
  assert.equal(symbol(extra, 'fixture_extra').kind, 'function');
  assert.ok(!extra.symbols.some(s => s.name === 'fixture_call'));
  assert.ok(!probe.symbols.some(s => s.name === 'fixture_extra'));
});

for (const [label, input] of [
  ['invalid magic', () => Buffer.from('not an ELF or archive')],
  ['truncated ELF header', () => fixture('libprobe.so.1').subarray(0, 20)],
  ['truncated archive member', () => fixture('libmembers.a').subarray(0, -16)],
  ['thin archive', () => fixture('libthin.a')],
]) {
  test(`rejects ${label}`, () => {
    const bytes = input();
    assert.throws(() => inspect(bytes));
  });
}
