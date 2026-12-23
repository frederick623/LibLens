const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { inspect } = require('../src/inspect');

const fixture = name => readFileSync(path.join(__dirname, 'fixtures', name));

function checkNotes(notes) {
  assert.ok(Array.isArray(notes));
  for (const note of notes) assert.equal(typeof note, 'string');
}

function members(file, format) {
  const result = inspect(fixture(file));
  assert.equal(result.format, format);
  checkNotes(result.notes);
  assert.ok(Array.isArray(result.members));
  for (const member of result.members) {
    checkNotes(member.notes);
    assert.ok(Array.isArray(member.symbols));
    for (const symbol of member.symbols) {
      assert.equal(typeof symbol.name, 'string');
      assert.equal(typeof symbol.defined, 'boolean');
      for (const key of ['kind', 'binding', 'address', 'size']) {
        assert.ok(Object.hasOwn(symbol, key), `missing symbol.${key}`);
      }
    }
  }
  return result.members;
}

function find(member, name) {
  const symbol = member.symbols.find(s => s.name.split('@')[0] === name);
  assert.ok(symbol, `missing ${name} in ${member.name ?? 'shared library'}`);
  return symbol;
}

for (const file of ['versioned.so', 'stripped.so']) {
  test(`${file}: exported function, data and unresolved import`, () => {
    const list = members(file, 'ELF');
    assert.equal(list.length, 1);
    const [elf] = list;
    assert.equal(elf.name, null);
    const fn = find(elf, 'public_total');
    assert.equal(fn.kind, 'function');
    assert.equal(fn.defined, true);
    assert.ok(BigInt(fn.address) > 0n);
    assert.ok(BigInt(fn.size) > 0n);

    const count = find(elf, 'exported_count');
    assert.equal(count.kind, 'object');
    assert.equal(count.binding.toLowerCase(), 'global');
    assert.equal(count.defined, true);
    assert.equal(BigInt(count.size), 4n);
    assert.equal(find(elf, 'required_value').defined, false);
    if (file === 'stripped.so') {
      assert.ok(!elf.symbols.some(s => s.name === 'private_bias'));
    }
  });
}

test('GNU archive resolves long names and scopes symbols to their members', () => {
  const list = members('members.a', 'archive');
  const long = 'second_member_with_a_gnu_long_name.o';
  assert.deepEqual(list.map(m => m.name).sort(), ['first.o', long]);
  const first = list.find(m => m.name === 'first.o');
  const read = find(first, 'first_read');
  assert.equal(read.kind, 'function');
  assert.equal(read.defined, true);
  assert.equal(find(first, 'second_value').defined, false);
  const value = find(list.find(m => m.name === long), 'second_value');
  assert.equal(value.kind, 'object');
  assert.equal(value.binding.toLowerCase(), 'weak');
  assert.equal(value.defined, true);
  assert.equal(BigInt(value.size), 4n);
});

// Rejection or a diagnostic result are both valid; never silently accept as empty.
function checkUnsupported(buffer) {
  let result;
  try {
    result = inspect(buffer);
  } catch (error) {
    assert.ok(error instanceof Error && error.message.trim());
    return;
  }
  const notes = [...result.notes, ...result.members.flatMap(m => m.notes)];
  assert.ok(notes.some(n => typeof n === 'string' && n.trim()), 'expected diagnostic');
  assert.ok(result.members.every(m => m.symbols.length === 0));
}

test('unrecognized format and truncated ELF/archive headers', () => {
  for (const input of [Buffer.from('not a binary'), fixture('versioned.so').subarray(0, 20),
    fixture('members.a').subarray(0, 21)]) {
    checkUnsupported(input);
  }
});

test('thin archive is reported, not treated as embedded ELF data', () => {
  checkUnsupported(fixture('thin.a'));
});
