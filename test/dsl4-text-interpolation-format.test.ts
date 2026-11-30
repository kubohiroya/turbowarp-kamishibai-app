import assert from 'node:assert/strict';
import {test} from 'vitest';

import {createDsl4RuntimeController} from '../src/dsl4/index.js';
import {createDsl4LocalizedPlayback} from '../src/dsl4/localized-playback.js';
import {normalizeDsl4LocalizedStory} from '../src/dsl4/localized-story.js';
import {
  dsl4TextInterpolationFallbackLocale,
  dsl4TextInterpolationFormats,
  evaluateDsl4TextInterpolation,
  formatDsl4TextNumber,
} from '../src/dsl4/text-interpolation.js';
import {dsl4TestSourceFrontend} from './helpers/dsl4-test-frontend.ts';
import {thrown} from './helpers/thrown-error.ts';

const variables: Record<string, string | number | boolean> = {
  score: 1234.5,
  ratio: 2.25,
  negative: -0.001,
  ready: true,
  name: 'Taro',
};
const read = (name: string) => variables[name];
const text = (interpolate: unknown, locale?: string) =>
  evaluateDsl4TextInterpolation({interpolate}, read, undefined, locale ? {locale} : {});

test('a number node formats in the given locale, without grouping unless asked', () => {
  assert.equal(text({number: {variable: 'score'}}), '1234.5');
  assert.equal(text({number: {variable: 'score'}, grouping: true}), '1,234.5');
  assert.equal(text({number: {variable: 'score'}, grouping: true}, 'de'), '1.234,5');
  assert.equal(text({number: {variable: 'score'}, grouping: true}, 'ja'), '1,234.5');
  assert.equal(text({number: {variable: 'score'}}, 'fr'), '1234,5');
  // French groups thousands with a narrow no-break space.
  assert.equal(text({number: 1234567, grouping: true}, 'fr'), '1 234 567');
});

test('fractionDigits fixes the digits after the point, rounding half away from zero', () => {
  assert.equal(text({number: {variable: 'ratio'}, fractionDigits: 1}), '2.3');
  assert.equal(text({number: -2.25, fractionDigits: 1}), '-2.3');
  assert.equal(text({number: 3, fractionDigits: 2}, 'de'), '3,00');
  assert.equal(text({number: 0.1 + 0.2}), '0.3');
  // Without fractionDigits, at most three digits are kept.
  assert.equal(text({number: 1 / 3}), '0.333');
  // Zero never shows a sign, including a value that rounds to zero.
  assert.equal(text({number: -0}), '0');
  assert.equal(text({number: {variable: 'negative'}, fractionDigits: 2}), '0.00');
});

test('without a playback language numbers use the fixed fallback, never the host locale', () => {
  assert.equal(dsl4TextInterpolationFallbackLocale, 'en-US');
  assert.equal(formatDsl4TextNumber(1234.5, {grouping: true}), '1,234.5');
  // An unusable locale tag falls back instead of failing the text.
  assert.equal(formatDsl4TextNumber(1234.5, {locale: 'not a locale!', grouping: true}), '1,234.5');
  assert.equal(formatDsl4TextNumber(1234.5, {locale: 'zxx', grouping: true}), '1,234.5');
});

test('a boolean node shows the author text for each value', () => {
  const node = (value: unknown) => ({boolean: value, true: 'はい', false: 'いいえ'});
  assert.equal(text(node({variable: 'ready'})), 'はい');
  assert.equal(text(node(false)), 'いいえ');
  assert.equal(text({join: ['準備: ', node({variable: 'ready'})]}), '準備: はい');
  // A bare boolean variable keeps reading true or false, as before.
  assert.equal(text({variable: 'ready'}), 'true');
});

test('number and boolean nodes reject the wrong value type and malformed nodes', () => {
  const rejects = (interpolate: unknown, pattern: RegExp) =>
    assert.throws(
      () => text(interpolate),
      (error) =>
        thrown(error).code === 'K4-TEXT-INTERPOLATION-001' &&
        pattern.test(String(thrown(error).message)),
      JSON.stringify(interpolate),
    );
  rejects({number: {variable: 'name'}}, /finite number/u);
  rejects({number: {variable: 'ready'}}, /finite number/u);
  rejects({boolean: {variable: 'score'}, true: 'y', false: 'n'}, /true or false/u);
  rejects({boolean: {variable: 'ready'}, true: 'y'}, /boolean, true and false/u);
  rejects({number: 1, fractionDigits: 21}, /0 to 20/u);
  rejects({number: 1, fractionDigits: 1.5}, /0 to 20/u);
  rejects({number: 1, grouping: 'yes'}, /true or false/u);
  rejects({number: 1, unit: 'kg'}, /only number, fractionDigits and grouping/u);
  rejects({number: {join: ['1', '2']}}, /number, a boolean, a variable or a constant/u);
  rejects({number: {variable: 'missing'}}, /Unknown story variable/u);
});

test('source validation checks declared types and counts only the literal budget', () => {
  const value = {
    interpolate: {
      join: ['x'.repeat(8192), {variable: 'name'}],
    },
  };
  assert.doesNotThrow(() =>
    evaluateDsl4TextInterpolation(value, read, undefined, {sourceValidation: true}),
  );
  assert.throws(() => evaluateDsl4TextInterpolation(value, read), /exceeds its text limit/u);
  assert.throws(
    () =>
      evaluateDsl4TextInterpolation({interpolate: {number: {variable: 'name'}}}, read, undefined, {
        sourceValidation: true,
      }),
    /requires a finite number/u,
  );
});

test('only expressions with a number or boolean node count as formatting', () => {
  assert.equal(dsl4TextInterpolationFormats({interpolate: {join: ['a', {number: 1}]}}), true);
  assert.equal(
    dsl4TextInterpolationFormats({interpolate: {boolean: true, true: 'y', false: 'n'}}),
    true,
  );
  assert.equal(dsl4TextInterpolationFormats({interpolate: {join: ['a', {variable: 'x'}]}}), false);
  assert.equal(dsl4TextInterpolationFormats('plain'), false);
});

function parse(scene: string) {
  return dsl4TestSourceFrontend.parse(
    `kamishibai: '4.0'
assets: {Idle: costume:Hero}
actors: {Hero: Idle}
textStyles: {body: {}}
variables: {score: 1234.5, ready: true, name: Taro}
scenes:
  opening:
${scene}
`,
    {sourceId: 'format.kamishibai.yaml'},
  );
}

test('the source accepts formatting nodes and checks them against the declared variables', () => {
  const accepted = parse(
    `    - Hero.setText:
        style: body
        text:
          interpolate:
            join:
              - {number: {variable: score}, fractionDigits: 1, grouping: true}
              - {boolean: {variable: ready}, true: ' 済', false: ' 未'}`,
  );
  assert.equal(accepted.ok, true, JSON.stringify(accepted.diagnostics));

  const wrongType = parse(
    `    - Hero.setText: {style: body, text: {interpolate: {number: {variable: name}}}}`,
  );
  assert.ok(
    wrongType.diagnostics.some(({code}) => code === 'K4-TEXT-INTERPOLATION-001'),
    JSON.stringify(wrongType.diagnostics),
  );

  const malformed = parse(
    `    - Hero.setText: {style: body, text: {interpolate: {number: {variable: score}, digits: 2}}}`,
  );
  assert.equal(malformed.ok, false);
});

test('playback formats numbers in the selected subtitle language, else the default', async () => {
  const parsed = parse(
    `    - Hero.setText:
        style: body
        text: {interpolate: {number: {variable: score}, fractionDigits: 1, grouping: true}}`,
  );
  assert.equal(parsed.ok, true, JSON.stringify(parsed.diagnostics));
  const localized = normalizeDsl4LocalizedStory({
    default: 'ja',
    tracks: {
      ja: {lines: {opening: {hello: {subtitle: 'こんにちは', voiceAsset: null}}}},
      de: {lines: {opening: {hello: {subtitle: 'Hallo', voiceAsset: null}}}},
    },
  });
  const drawn: unknown[] = [];
  const run = async (localizedPlayback?: ReturnType<typeof createDsl4LocalizedPlayback>) => {
    const controller = createDsl4RuntimeController({
      storyDocument: parsed.storyDocument as Readonly<Record<string, unknown>>,
      ...(localizedPlayback ? {localizedPlayback} : {}),
      port: {
        setText(payload: Readonly<Record<string, unknown>>) {
          drawn.push(payload.text);
        },
      },
    });
    await controller.start();
    assert.equal(controller.getState().status, 'finished');
  };
  await run(createDsl4LocalizedPlayback(localized, ['de']));
  const german = createDsl4LocalizedPlayback(localized, ['de']);
  german.setSelection('subtitle', null);
  await run(german);
  await run();
  const plain = (runs: unknown) =>
    (runs as {text: string}[]).map((segment) => segment.text).join('');
  assert.deepEqual(drawn.map(plain), ['1.234,5', '1,234.5', '1,234.5']);
});
