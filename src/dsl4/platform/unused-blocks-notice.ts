import {createRuntimeErrorPresentation} from './runtime-error-presentation.js';

const effects: readonly (readonly [RegExp, readonly [string, string]])[] = [
  [
    /^K4-STORY-HAT-MIXED-001$/u,
    [
      '「紙芝居 4.0」の台本を上演します。「組込YAML」の台本は使っていません。',
      'The story below the Kamishibai hat is played. The embedded YAML story is not used.',
    ],
  ],
  [
    /^K4-STORY-HAT-UNNAMED-001$/u,
    [
      'スプライトにある名前のない「紙芝居 4.0」は使っていません。',
      'The unnamed Kamishibai hat of a sprite is not used.',
    ],
  ],
  [
    /./u,
    [
      'パレットから置いた「紙芝居の設定」は使っていません。',
      'The settings below the settings hat from the palette are not used.',
    ],
  ],
];

/** Tell the author, in the editor only, that the story plays without some of the blocks. */
export function describeDsl4UnusedBlocks(problem: unknown, locale: 'ja' | 'en'): string {
  const {code, message} = (problem ?? {}) as {code?: string; message?: string};
  const view = createRuntimeErrorPresentation(
    {code, message, cause: (problem as {cause?: unknown})?.cause},
    locale,
  );
  const cause = ((problem as {cause?: {code?: unknown}})?.cause?.code ?? code ?? '') as string;
  const [, effect] = effects.find(([matches]) => matches.test(cause)) ?? effects.at(-1)!;
  return `${effect[locale === 'ja' ? 0 : 1]}\n${view.title}${locale === 'ja' ? '。' : '. '}${view.recovery}`;
}
