import assert from 'node:assert/strict';
import {Ajv2020} from 'ajv/dist/2020.js';
import {test} from 'vitest';

import editorSchema from '../schema/dsl-4-editor.schema.json' with {type: 'json'};
import schema from '../schema/dsl-4.schema.json' with {type: 'json'};
import {createDsl4LocalizedPlayback} from '../src/dsl4/localized-playback.js';
import {normalizeDsl4LocalizedStory} from '../src/dsl4/localized-story.js';
import {createDsl4StagePoseFeedbackPresenter} from '../src/dsl4/platform/stage-pose-feedback-presenter.js';
import {createDsl4ProductionSourceFrontend} from '../src/dsl4/production-source-frontend.js';
import {createDsl4SourceGraphFrontend} from '../src/dsl4/source-graph-frontend.js';
import {createDsl4SourceGraph} from '../src/dsl4/source-graph.js';
import {createFakeDocument, type FakeElement} from './helpers/fake-dom.ts';

const frontend = createDsl4SourceGraphFrontend(
  createDsl4ProductionSourceFrontend(schema, {localizedStoryEnabled: true}),
);
const story = `kamishibai: '4.0'
localization:
  default: ja
  tracks: {ja: ja.k4.yml, en: en.k4.yml}
assets:
  HeroIdle: costume:Hero
  RescuePose: {kind: recognitionModel, file: pose-models/rescue}
actors: {Hero: HeroIdle}
recognition:
  feedback:
    mode: presenter
    style: stage-overlay
    classes: [{pose: Class 2, label: その他}]
    guides: {help: {title: 助けのポーズ, hint: 両手を広げる}}
scenes:
  rescue:
    recognitionModel: RescuePose
    actions:
      - Hero.pose: {steps: [{pose: help}, {pose: stand}]}
`;

async function load(files: Readonly<Record<string, string>>) {
  const sources: Readonly<Record<string, string>> = {
    'story.k4.yml': story,
    'ja.k4.yml': 'poseGuides: {help: {label: 助け}}\n',
    ...files,
  };
  const graph = await createDsl4SourceGraph('story.k4.yml', {
    localizedStoryEnabled: true,
    readSource: async (name) => {
      const source = sources[name];
      if (source === undefined) throw new Error(`missing ${name}`);
      return source;
    },
  });
  return frontend.parse(graph, {
    featureFlags: {dsl4LocalizedStory: true},
    maxComposedSourceBytes: 1024 * 1024,
    sourceId: 'main',
  });
}

test('the track schemas accept translated guide texts and nothing else', () => {
  for (const source of [schema, editorSchema]) {
    const ajv = new Ajv2020({strict: true});
    ajv.addSchema(source);
    const validate = ajv.compile({$ref: `${source.$id}#/$defs/localizedTrackDocument`});
    assert.equal(
      validate({
        poseGuides: {'Class 1': {label: 'A', title: 'B', hint: 'C', imageAlt: 'D'}},
      }),
      true,
    );
    for (const guide of [{}, {title: ' '}, {image: 'Picture'}, {title: 1}])
      assert.equal(validate({poseGuides: {help: guide}}), false, JSON.stringify(guide));
  }
});

test('composes pose guides from included language modules into the story', async () => {
  const result = await load({
    'en.k4.yml': 'include: en/pose.k4.yml\nposeGuides: {help: {title: Call for help}}\n',
    'en/pose.k4.yml':
      'poseGuides:\n  help: {hint: Spread your arms}\n  Class 2: {label: Other}\n  stand: {title: Stand}\n',
  });
  assert.deepEqual(result.diagnostics, []);
  assert.ok(result.ok);
  const localization = result.storyDocument.localization as {
    tracks: Record<string, {poseGuides?: unknown}>;
  };
  assert.deepEqual(localization.tracks.en?.poseGuides, {
    help: {title: 'Call for help', hint: 'Spread your arms'},
    'Class 2': {label: 'Other'},
    stand: {title: 'Stand'},
  });
});

test('reports an unknown pose, a repeated text and a malformed guide where they are written', async () => {
  const unknown = await load({'en.k4.yml': 'poseGuides:\n  halp:\n    title: Help\n'});
  assert.deepEqual(
    unknown.diagnostics.map(({code, sourceId, range}) => [code, sourceId, range.start.line]),
    [['K4-LOCALIZATION-POSE-GUIDE-UNKNOWN', 'en.k4.yml', 3]],
  );
  await assert.rejects(
    load({
      'en.k4.yml': 'include: more.k4.yml\nposeGuides: {help: {title: One}}\n',
      'more.k4.yml': 'poseGuides: {help: {title: Two}}\n',
    }),
    {code: 'K4-LOCALIZATION-POSE-GUIDE-DUPLICATE', message: /en.*help\/title/u},
  );
  for (const guide of ['{image: Picture}', '{}', "{title: ''}", 'text'])
    await assert.rejects(load({'en.k4.yml': `poseGuides: {help: ${guide}}\n`}), {
      code: 'K4-LOCALIZATION-POSE-GUIDE-INVALID',
    });
});

function playback() {
  return createDsl4LocalizedPlayback(
    normalizeDsl4LocalizedStory({
      default: 'ja',
      tracks: {
        ja: {lines: {}, poseGuides: {help: {label: '助け', title: '助けのポーズ'}}},
        en: {lines: {}, poseGuides: {help: {title: 'Call for help'}}},
      },
    }),
    ['en'],
  );
}

test('resolves each text from the subtitle language, then the default', () => {
  const localized = playback();
  assert.deepEqual(localized.channels.subtitle, ['ja', 'en']);
  assert.deepEqual(localized.resolvePoseGuide('help'), {label: '助け', title: 'Call for help'});
  localized.setSelection('subtitle', null);
  assert.deepEqual(localized.resolvePoseGuide('help'), {label: '助け', title: '助けのポーズ'});
  assert.deepEqual(localized.resolvePoseGuide('toString'), {});
});

test('redraws the visible guide in the language chosen during a wait', () => {
  const document = createFakeDocument();
  Object.assign(document.body, {closest: () => null});
  const createElement = document.createElement;
  document.createElement = (tag) => {
    const node = createElement(tag);
    const style = node.style;
    Object.defineProperties(style, {
      setProperty: {value: (key: string, value: string) => (style[key] = value)},
      removeProperty: {value: (key: string) => delete style[key]},
    });
    return node;
  };
  const localized = playback();
  const presenter = createDsl4StagePoseFeedbackPresenter({
    container: document.body as unknown as HTMLElement,
    locale: () => localized.getFormattingLocale(),
    guide: (pose) => ({
      ...(pose === 'help' ? {hint: '両手を広げる'} : {}),
      ...localized.resolvePoseGuide(pose),
    }),
    onSkip() {},
  });
  const root = document.body.children.find(({dataset}) => dataset.dsl4StagePoseGuide === 'true');
  assert.ok(root);
  const texts = (node: FakeElement): string[] => [
    ...(node.textContent ? [node.textContent] : []),
    ...node.children.flatMap(texts),
  ];
  const show = () => {
    presenter.onPoseState({
      phase: 'waiting',
      target: 'Hero',
      pose: 'help',
      stepIndex: 0,
      confidence: 0.2,
      progress: 0,
    });
    return texts(root);
  };
  const english = show();
  for (const text of ['Call for help', '両手を広げる', '助け', 'Next', 'Try the pose'])
    assert.ok(english.includes(text), text);
  assert.equal(root.getAttribute('aria-label'), 'Pose guide');
  localized.setSelection('subtitle', 'ja');
  const japanese = show();
  for (const text of ['助けのポーズ', '次へ', '正しいポーズを取ろう'])
    assert.ok(japanese.includes(text), text);
  assert.equal(japanese.includes('Call for help'), false);
  assert.equal(root.getAttribute('aria-label'), 'ポーズ案内');
  presenter.dispose();
});

test('the poses of a cycle can be translated too', async () => {
  const cycle = story.replace(
    '{steps: [{pose: help}, {pose: stand}]}',
    '{cycle: {poses: [left, right], count: 2, maxGapSeconds: 4}}',
  );
  assert.notEqual(cycle, story);
  const files = {'story.k4.yml': cycle, 'ja.k4.yml': 'poseGuides: {left: {title: 左}}\n'};
  const parsed = await load({...files, 'en.k4.yml': 'poseGuides: {right: {title: Right}}\n'});
  assert.equal(parsed.ok, true, JSON.stringify(parsed.diagnostics));
  const unknown = await load({...files, 'en.k4.yml': 'poseGuides: {jump: {title: Jump}}\n'});
  assert.deepEqual(
    unknown.diagnostics.map(({code}) => code),
    ['K4-LOCALIZATION-POSE-GUIDE-UNKNOWN'],
  );
});
