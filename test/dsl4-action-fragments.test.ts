import assert from 'node:assert/strict';
import {test} from 'vitest';

import {serializeDsl4CanonicalDocument} from '../src/dsl4/canonical-document.js';
import {createDsl4SourceGraph, Dsl4SourceGraphError} from '../src/dsl4/source-graph.js';
import {createDsl4SourceGraphFrontend} from '../src/dsl4/source-graph-frontend.js';
import {
  dsl4TestProductionSourceFrontend,
  dsl4TestSourceFrontend,
} from './helpers/dsl4-test-frontend.ts';

const options = {featureFlags: {dsl4Runtime: true}, maxComposedSourceBytes: 1024 * 1024};

function graphOf(sources: Record<string, string>) {
  return createDsl4SourceGraph('story.k4.yml', {
    readSource: (sourcePath) => {
      const source = sources[sourcePath];
      if (source === undefined) throw new Error(`missing fixture: ${sourcePath}`);
      return source;
    },
  });
}

async function parse(sources: Record<string, string>, frontend = dsl4TestSourceFrontend) {
  return createDsl4SourceGraphFrontend(frontend).parse(await graphOf(sources), {
    ...options,
    sourceId: 'main',
  });
}

async function graphError(sources: Record<string, string>) {
  try {
    await graphOf(sources);
  } catch (error) {
    assert(error instanceof Dsl4SourceGraphError);
    return error;
  }
  assert.fail('the Source Graph accepted the fragment');
}

const declarations = `
kamishibai: '4.0'
assets:
  Hero: costume:Hero
  Sea:
    kind: backdrop
    file: image/sea.svg
actors:
  Hero: Hero
`;

/** The same story written in one document, as the fragments must compose to. */
const inline = `${declarations}
include: [scenes/opening.k4.yml]
`;
const inlineScene = `
scenes:
  opening:
    actions:
      - stage: Sea
      - Hero.show: {skin: Hero, x: 0, y: 0, scale: 100}
      - Hero.say: {text: one, seconds: 1}
      - Hero.say: {text: two, seconds: 1}
      - Hero.say: {text: three, seconds: 1}
      - Hero.hide: {}
  closing:
    - Hero.say: {text: four, seconds: 1}
`;

const fragments = {
  'story.k4.yml': inline,
  'scenes/opening.k4.yml': `
scenes:
  opening:
    actions:
      - stage: Sea
      - include: {actions: opening-2.k4.yml}
      - Hero.hide: {}
  closing:
    - include: {actions: parts/closing.k4.yml}
`,
  'scenes/opening-2.k4.yml': `
actions:
  - Hero.show: {skin: Hero, x: 0, y: 0, scale: 100}
  - Hero.say: {text: one, seconds: 1}
  - include: {actions: opening-3.k4.yml}
`,
  'scenes/opening-3.k4.yml': `
actions:
  - Hero.say: {text: two, seconds: 1}
  - Hero.say: {text: three, seconds: 1}
`,
  'scenes/parts/closing.k4.yml': `
actions:
  - Hero.say: {text: four, seconds: 1}
`,
};

test('fragments compose to the same story as the actions written in place', async () => {
  const expected = await parse({'story.k4.yml': inline, 'scenes/opening.k4.yml': inlineScene});
  const actual = await parse(fragments);
  assert.equal(expected.ok, true, JSON.stringify(expected.diagnostics));
  assert.equal(actual.ok, true, JSON.stringify(actual.diagnostics));
  assert.equal(actual.canonicalSource, expected.canonicalSource);
  assert.equal(
    serializeDsl4CanonicalDocument(
      dsl4TestSourceFrontend.parse(actual.canonicalSource, {sourceId: 'main'}),
    ),
    serializeDsl4CanonicalDocument(
      dsl4TestSourceFrontend.parse(expected.canonicalSource, {sourceId: 'main'}),
    ),
  );
});

test('the graph keeps fragments as included documents, outside the include lists', async () => {
  const graph = await graphOf(fragments);
  assert.deepEqual(graph.discoveryOrder, [
    'story.k4.yml',
    'scenes/opening.k4.yml',
    'scenes/opening-2.k4.yml',
    'scenes/parts/closing.k4.yml',
    'scenes/opening-3.k4.yml',
  ]);
  const opening = graph.nodes.find((node) => node?.sourcePath === 'scenes/opening.k4.yml')!;
  assert.deepEqual(
    opening.includes.map(({path, fragment}) => ({path, fragment})),
    [
      {path: 'scenes/opening-2.k4.yml', fragment: true},
      {path: 'scenes/parts/closing.k4.yml', fragment: true},
    ],
  );
});

test('composed actions point back at the fragment documents that wrote them', async () => {
  const result = await parse(fragments);
  assert.equal(result.ok, true);
  const story = result.storyDocument as unknown as {
    sourceOrigins: Record<string, {sourceId: string; range: {start: {line: number}}}>;
  };
  const origin = (path: string) => story.sourceOrigins[path]!;
  assert.equal(origin('/scenes/opening/actions/0').sourceId, 'scenes/opening.k4.yml');
  assert.equal(origin('/scenes/opening/actions/1').sourceId, 'scenes/opening-2.k4.yml');
  assert.equal(origin('/scenes/opening/actions/2').range.start.line, 4);
  assert.equal(origin('/scenes/opening/actions/3').sourceId, 'scenes/opening-3.k4.yml');
  assert.equal(origin('/scenes/opening/actions/4/args').sourceId, 'scenes/opening-3.k4.yml');
  assert.equal(origin('/scenes/opening/actions/4').range.start.line, 4);
  assert.equal(origin('/scenes/opening/actions/5').sourceId, 'scenes/opening.k4.yml');
  assert.equal(origin('/scenes/opening/actions/5').range.start.line, 7);
  assert.equal(origin('/scenes/closing/actions/0').sourceId, 'scenes/parts/closing.k4.yml');
});

test('a diagnostic about a fragment action is reported in the fragment', async () => {
  const result = await parse({
    ...fragments,
    'scenes/opening-3.k4.yml': `
actions:
  - Hero.say: {text: two, seconds: 1}
  - Villain.say: {text: three, seconds: 1}
`,
  });
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0]!.sourceId, 'scenes/opening-3.k4.yml');
  assert.equal(result.diagnostics[0]!.range.start.line, 4);
});

test('fragments expand inside narrative control and keep their locations', async () => {
  const sources = {
    'story.k4.yml': `${declarations}
variables:
  brave: true
scenes:
  opening:
    - if:
        condition: {variable: brave}
        then:
          - include: {actions: brave.k4.yml}
        else:
          - Hero.say: {text: no, seconds: 1}
    - forEach:
        as: row
        items: [{text: a}, {text: b}]
        do:
          - include: {actions: row.k4.yml}
`,
    'brave.k4.yml': `
actions:
  - Hero.say: {text: yes, seconds: 1}
  - Hero.say: {text: again, seconds: 1}
`,
    'row.k4.yml': `
actions:
  - Hero.say: {text: {ref: row.text}, seconds: 1}
`,
  };
  const inlineStory = {
    'story.k4.yml': `${declarations}
variables:
  brave: true
scenes:
  opening:
    - if:
        condition: {variable: brave}
        then:
          - Hero.say: {text: yes, seconds: 1}
          - Hero.say: {text: again, seconds: 1}
        else:
          - Hero.say: {text: no, seconds: 1}
    - forEach:
        as: row
        items: [{text: a}, {text: b}]
        do:
          - Hero.say: {text: {ref: row.text}, seconds: 1}
`,
  };
  const actual = await parse(sources, dsl4TestProductionSourceFrontend);
  const expected = await parse(inlineStory, dsl4TestProductionSourceFrontend);
  assert.equal(actual.ok, true, JSON.stringify(actual.diagnostics));
  assert.equal(actual.canonicalSource, expected.canonicalSource);
  const story = actual.storyDocument as unknown as {
    scenes: {actions: {id: string}[]}[];
    sourceOrigins: Record<string, {sourceId: string}>;
  };
  const sourceIds = story.scenes[0]!.actions.map(({id}) => story.sourceOrigins[id]?.sourceId);
  assert(sourceIds.includes('brave.k4.yml'), JSON.stringify(sourceIds));
  assert(sourceIds.includes('row.k4.yml'), JSON.stringify(sourceIds));
});

test('a fragment holds only actions and is reached only where an action goes', async () => {
  const base = {
    'story.k4.yml': `${declarations}\nscenes:\n  a:\n    - include: {actions: part.k4.yml}\n`,
  };
  let error = await graphError({
    ...base,
    'part.k4.yml': 'actions:\n  - Hero.hide: {}\nassets:\n  Extra: costume:Extra\n',
  });
  assert.equal(error.code, 'K4-FRAGMENT-SOURCE-001');
  assert.equal(error.sourcePath, 'part.k4.yml');

  error = await graphError({...base, 'part.k4.yml': 'scenes:\n  b:\n    - Hero.hide: {}\n'});
  assert.equal(error.code, 'K4-FRAGMENT-INCLUDE-002');
  assert.equal(error.sourcePath, 'story.k4.yml');
  assert.equal(error.range?.start.line, 13);

  error = await graphError({
    'story.k4.yml': `${declarations}\ninclude: part.k4.yml\nscenes:\n  a:\n    - Hero.hide: {}\n`,
    'part.k4.yml': 'actions:\n  - Hero.hide: {}\n',
  });
  assert.equal(error.code, 'K4-FRAGMENT-INCLUDE-002');

  error = await graphError({...base, 'part.k4.yml': 'actions: {}\n'});
  assert.equal(error.code, 'K4-FRAGMENT-SOURCE-001');

  error = await graphError({'story.k4.yml': "kamishibai: '4.0'\nactions:\n  - wait: 1\n"});
  assert.equal(error.code, 'K4-FRAGMENT-SOURCE-001');
});

test('fragment includes are checked for shape, missing files and cycles', async () => {
  let error = await graphError({
    'story.k4.yml': `${declarations}\nscenes:\n  a:\n    - include: {actions: part.k4.yml, args: {}}\n`,
  });
  assert.equal(error.code, 'K4-FRAGMENT-INCLUDE-001');
  assert.equal(error.range?.start.line, 13);

  error = await graphError({
    'story.k4.yml': `${declarations}\nscenes:\n  a:\n    - include: {actions: missing.k4.yml}\n`,
  });
  assert.equal(error.code, 'K4-INCLUDE-READ-001');

  error = await graphError({
    'story.k4.yml': `${declarations}\nscenes:\n  a:\n    - include: {actions: one.k4.yml}\n`,
    'one.k4.yml': 'actions:\n  - include: {actions: two.k4.yml}\n',
    'two.k4.yml': 'actions:\n  - include: {actions: one.k4.yml}\n',
  });
  assert.equal(error.code, 'K4-INCLUDE-CYCLE');
});

test('a fragment can be included more than once', async () => {
  const result = await parse({
    'story.k4.yml': `${declarations}
scenes:
  a:
    - include: {actions: part.k4.yml}
    - include: {actions: part.k4.yml}
`,
    'part.k4.yml': 'actions:\n  - Hero.say: {text: hi, seconds: 1}\n',
  });
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  const story = result.storyDocument as unknown as {scenes: {actions: unknown[]}[]};
  assert.equal(story.scenes[0]!.actions.length, 2);
});

test('a block script keeps each fragment as its own script and reads back the same story', async () => {
  const {strFromU8, strToU8, unzipSync, zipSync} = await import('fflate');
  const {authorDsl4BlockSourceGraphSb3} =
    await import('../src/builder/dsl4-block-source-author.js');
  const {createDsl4BlockSourceGraph} = await import('../src/dsl4/block-source-export.js');
  const {extractDsl4BlockSourcesFromProject} =
    await import('../src/dsl4/turbowarp-yaml-json-block-source.js');
  const {canonicalDsl4AuthoringOpcode} = await import('../src/dsl4/block-source-shared.js');
  const runtime = (source: string) =>
    `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  const base = (runtimeSource: string) =>
    zipSync({
      'project.json': strToU8(
        JSON.stringify({
          targets: [{isStage: true, name: 'Stage', blocks: {}}],
          extensions: ['kubohiroyakamishibai4'],
          extensionURLs: {kubohiroyakamishibai4: runtime(runtimeSource)},
        }),
      ),
    });
  const graph = await graphOf(fragments);
  const authored = await authorDsl4BlockSourceGraphSb3({
    baseBytes: base('// Kamishibai capabilities: action-fragments-v1\n'),
    sourceGraph: graph,
    sourceFrontend: dsl4TestSourceFrontend,
  });
  assert(authored.ok, JSON.stringify(authored.diagnostics));
  const project = JSON.parse(strFromU8(unzipSync(authored.bytes)['project.json']!));
  const blocks = Object.values(project.targets[0].blocks) as {
    opcode: string;
    topLevel: boolean;
    inputs: Record<string, unknown>;
  }[];
  const opcode = (block: {opcode: string}) =>
    canonicalDsl4AuthoringOpcode(block.opcode).replace(/^.*_/u, '');
  // One script per document: the entry, its scene document and three fragments.
  assert.equal(blocks.filter((block) => opcode(block) === 'kamishibai').length, 5);
  assert.equal(blocks.filter((block) => opcode(block) === 'actionFragment').length, 3);
  assert.equal(blocks.filter((block) => opcode(block) === 'includeActions').length, 3);

  const readBack = await createDsl4BlockSourceGraph(extractDsl4BlockSourcesFromProject(project));
  const reparsed = createDsl4SourceGraphFrontend(dsl4TestSourceFrontend).parse(readBack, {
    ...options,
    sourceId: 'main',
  });
  const original = await parse(fragments);
  assert.equal(reparsed.ok, true, JSON.stringify(reparsed.diagnostics));
  // A scene written as {actions} without other properties reads back as a plain list.
  const canonical = (source: string) =>
    serializeDsl4CanonicalDocument(dsl4TestSourceFrontend.parse(source, {sourceId: 'main'}));
  assert.equal(canonical(reparsed.canonicalSource), canonical(original.canonicalSource));

  const refused = await authorDsl4BlockSourceGraphSb3({
    baseBytes: base('// an older runtime\n'),
    sourceGraph: graph,
    sourceFrontend: dsl4TestSourceFrontend,
  }).then(
    () => undefined,
    (error: {code?: string}) => error.code,
  );
  assert.equal(refused, 'K4-FRAGMENT-RUNTIME-001');
});

test('a fragment include is not a macro call, and an uncomposed one says how to read it', async () => {
  const {findDsl4ActionMacroPath} = await import('../src/dsl4/action-macros.js');
  assert.equal(
    findDsl4ActionMacroPath({scenes: {a: [{include: {actions: 'part.k4.yml'}}]}}),
    undefined,
  );
  assert.deepEqual(findDsl4ActionMacroPath({scenes: {a: [{include: {macro: 'm'}}]}}), [
    'scenes',
    'a',
    0,
    'include',
  ]);
  const result = dsl4TestProductionSourceFrontend.parse(
    `${declarations}\nscenes:\n  a:\n    - include: {actions: part.k4.yml}\n`,
    {sourceId: 'main'},
  );
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0]!.code, 'K4-FRAGMENT-INCLUDE-003');
  assert.equal(result.diagnostics[0]!.range.start.line, 13);
});
