import test from 'node:test';
import assert from 'node:assert/strict';
import { slug, cleanRegion, normYear, fill, stepFor, fmtVal, agesFromLabel, dedupe, sameDefinition, diffQuestions } from '../scripts/ingest/lib.mjs';

test('cleanRegion strips DHS hierarchy dots and collapses doubled spaces', () => {
  assert.equal(cleanRegion('..Yobe'), 'Yobe');
  assert.equal(cleanRegion('Western  Cape'), 'Western Cape');
  assert.equal(cleanRegion('  ..FCT Abuja '), 'FCT Abuja');
});

test('slug makes stable kebab-case ids, including accented names', () => {
  assert.equal(slug('Petén'), 'peten');
  assert.equal(slug('East Kalimantan (before 2017)'), 'east-kalimantan-before-2017');
  assert.equal(slug('FCT Abuja'), 'fct-abuja');
});

test('normYear keeps DHS labels and shortens four-digit ranges', () => {
  assert.equal(normYear('2024'), '2024');
  assert.equal(normYear('2023-24'), '2023-24');
  assert.equal(normYear('1999-2000'), '1999-00');
});

test('fill replaces placeholders and throws on a missing one', () => {
  assert.equal(fill('in {place} ({year} DHS)', { place: 'Nigeria', year: '2024' }), 'in Nigeria (2024 DHS)');
  assert.throws(() => fill('aged {ages}', { ages: null }), /\{ages\}/);
  assert.throws(() => fill('{nope}', {}), /\{nope\}/);
});

test('stepFor and fmtVal keep the published precision', () => {
  assert.equal(stepFor(0), 1);
  assert.equal(stepFor(1), 0.1);
  assert.equal(stepFor(2), 0.01);
  assert.equal(fmtVal({ Value: 4.8, Precision: 1 }, 'children per woman'), '4.8');
  assert.equal(fmtVal({ Value: 33.4, Precision: 1 }, '%'), '33.4%');
  assert.equal(fmtVal({ Value: 110, Precision: 0 }, 'deaths'), '110');
});

test('agesFromLabel reads the age range DHS puts on national rows', () => {
  assert.equal(agesFromLabel('Total 15-49'), '15–49');
  assert.equal(agesFromLabel('Total'), null);
  assert.equal(agesFromLabel(undefined), null);
});

test('dedupe collapses identical duplicates and reports disagreeing ones', () => {
  const problems = [];
  const rows = [
    { SurveyId: 'BD2022DHS', CharacteristicId: 1, DataId: 9, Value: 2.5, IndicatorId: 'X', CharacteristicLabel: 'Barishal' },
    { SurveyId: 'BD2022DHS', CharacteristicId: 1, DataId: 8, Value: 2.5, IndicatorId: 'X', CharacteristicLabel: 'Barishal' },
    { SurveyId: 'BD2022DHS', CharacteristicId: 2, DataId: 7, Value: 3.0, IndicatorId: 'X', CharacteristicLabel: 'Dhaka' },
    { SurveyId: 'BD2022DHS', CharacteristicId: 2, DataId: 6, Value: 3.1, IndicatorId: 'X', CharacteristicLabel: 'Dhaka' },
  ];
  const out = dedupe(rows, p => problems.push(p));
  assert.equal(out.length, 2);
  assert.equal(out.find(r => r.CharacteristicId === 1).DataId, 8, 'keeps the lowest DataId');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /disagree \(3 vs 3\.1\)/);
});

test('sameDefinition ignores whitespace and a trailing full stop only', () => {
  assert.ok(sameDefinition('Percentage of women never married', 'Percentage of women  never married.'));
  assert.ok(!sameDefinition('Percentage of women never married', 'Percentage of men never married'));
});

test('diffQuestions reports added, removed and changed values by id', () => {
  const d = diffQuestions(
    [{ id: 'a', actual: 1 }, { id: 'b', actual: 2 }, { id: 'c', actual: 3 }],
    [{ id: 'a', actual: 1 }, { id: 'b', actual: 2.5 }, { id: 'd', actual: 4 }]
  );
  assert.deepEqual(d.added, ['d']);
  assert.deepEqual(d.removed, ['c']);
  assert.deepEqual(d.changed, [{ id: 'b', from: 2, to: 2.5 }]);
});
