import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildXlsx, colName, ref } from './xlsx.ts';
import { projectWorkbook } from './exportXlsx.ts';
import { analyze } from '../../../../packages/calc-core/src/analyze.ts';
import { loadLibrary, G1, G6 } from '../../../../packages/calc-core/test/fixtures.ts';

/** Leest een STORE-zip uit (zoals buildXlsx die maakt). */
function unzip(bytes: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  while (dv.getUint32(p, true) === 0x04034b50) {
    const size = dv.getUint32(p + 18, true);
    const nameLen = dv.getUint16(p + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 30, p + 30 + nameLen));
    out.set(name, new TextDecoder().decode(bytes.subarray(p + 30 + nameLen, p + 30 + nameLen + size)));
    p += 30 + nameLen + size;
  }
  return out;
}

test('kolomnamen en celverwijzingen', () => {
  assert.equal(colName(0), 'A');
  assert.equal(colName(25), 'Z');
  assert.equal(colName(26), 'AA');
  assert.equal(ref(1, 5), 'B5');
});

test('xlsx: zip met werkbladen, formules en tekst', () => {
  const files = unzip(buildXlsx([{ name: 'Blad/1', rows: [[{ v: 'A & B' }, { v: 2 }, { f: 'B1*2', s: 'eur' }]] }]));
  assert.ok(files.has('[Content_Types].xml') && files.has('xl/workbook.xml') && files.has('xl/styles.xml'));
  const sheet = files.get('xl/worksheets/sheet1.xml')!;
  assert.match(sheet, /<f>B1\*2<\/f>/);
  assert.match(sheet, /A &amp; B/);
  assert.match(files.get('xl/workbook.xml')!, /name="Blad1"/);
});

test('projectwerkboek: vier bladen, kostenoverzicht met formules', () => {
  const lib = loadLibrary();
  for (const input of [G1, { ...G6, vat: { newBuildSale: true } }]) {
    const files = unzip(projectWorkbook(analyze(input, lib)));
    const wb = files.get('xl/workbook.xml')!;
    for (const n of ['Kostenoverzicht', 'Cashflow per jaar', 'Cashflow per maand', 'Kerncijfers']) assert.match(wb, new RegExp(`name="${n}"`));
    assert.match(files.get('xl/worksheets/sheet1.xml')!, /IF\(F\d+=&quot;ja&quot;,B\d+,E\d+\)/);
  }
});
