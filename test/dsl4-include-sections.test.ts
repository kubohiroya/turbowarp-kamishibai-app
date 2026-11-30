import assert from 'node:assert/strict';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import {parse} from 'yaml';
import {test} from 'vitest';

import {authorDsl4BlockSourceGraphSb3} from '../src/builder/dsl4-block-source-author.js';
import {canonicalDsl4AuthoringOpcode} from '../src/dsl4/block-source-shared.js';
import {createDsl4BlockSourceGraph} from '../src/dsl4/block-source-export.js';
import {createDsl4SourceGraph, Dsl4SourceGraphError} from '../src/dsl4/source-graph.js';
import {createDsl4SourceGraphFrontend} from '../src/dsl4/source-graph-frontend.js';
import {dsl4SourceDeclaresIncludes} from '../src/dsl4/source-include-detection.js';
import {
  dsl4IncludePaths,
  readDsl4IncludeEntries,
  writeDsl4IncludeEntries,
} from '../src/dsl4/source-include-entries.js';
import {
  createDsl4StructuredBlockSourceDeclaration,
  readDsl4StructuredBlockSource,
} from '../src/dsl4/structured-block-source.js';
import {extractDsl4BlockSourcesFromProject} from '../src/dsl4/turbowarp-yaml-json-block-source.js';
import {dsl4TestProductionSourceFrontend as frontend} from './helpers/dsl4-test-frontend.ts';

const prefix = 'kubohiroyakamishibaiauthoring4_';
const graphFrontend = createDsl4SourceGraphFrontend(frontend);
const parseOptions = {featureFlags: {dsl4Runtime: true}, maxComposedSourceBytes: 1024 * 1024};

const scene = (id: string) => `scenes:\n  ${id}:\n    - wait: 1\n`;
function sources(condition: boolean) {
  return {
    'main.k4.yml': [
      "kamishibai: '4.0'",
      'include:',
      '  - well.k4.yml',
      '  - haru.k4.yml',
      'invalidate:',
      `  - condition: ${condition}`,
      '    after: well.k4.yml',
      '    then:',
      '      include:',
      '        - ryoshi.k4.yml',
      '',
    ].join('\n'),
    'well.k4.yml': scene('well'),
    'haru.k4.yml': scene('haru'),
    'ryoshi.k4.yml': scene('ryoshi'),
  } as Record<string, string>;
}
async function graphOf(files: Record<string, string>) {
  return createDsl4SourceGraph('main.k4.yml', {
    readSource: (sourcePath) => {
      const text = files[sourcePath];
      if (text === undefined) throw new Error(`missing fixture: ${sourcePath}`);
      return text;
    },
  });
}
function sceneIds(parsed: unknown) {
  const story = (parsed as {storyDocument?: {scenes: {id: string}[]}}).storyDocument;
  assert(story, JSON.stringify((parsed as {diagnostics?: unknown}).diagnostics));
  return story.scenes.map(({id}) => id);
}

test('places include sections after the plain include they name and writes them back', () => {
  const source = parse(sources(false)['main.k4.yml']!);
  const entries = readDsl4IncludeEntries(source);
  assert.deepEqual(entries, [
    'well.k4.yml',
    {condition: false, paths: ['ryoshi.k4.yml']},
    'haru.k4.yml',
  ]);
  assert.deepEqual(
    dsl4IncludePaths(entries!).map(({path, enabled}) => [path, enabled]),
    [
      ['well.k4.yml', true],
      ['ryoshi.k4.yml', false],
      ['haru.k4.yml', true],
    ],
  );
  assert.deepEqual(writeDsl4IncludeEntries(entries!), {
    include: source.include,
    invalidate: source.invalidate,
  });
  // A section after the last plain include omits after: it comes last.
  assert.deepEqual(writeDsl4IncludeEntries(['a.k4.yml', {condition: true, paths: ['b.k4.yml']}]), {
    include: ['a.k4.yml'],
    invalidate: [{condition: true, then: {include: ['b.k4.yml']}}],
  });
  assert.throws(
    () => writeDsl4IncludeEntries([{condition: false, paths: ['b.k4.yml']}, 'a.k4.yml']),
    /cannot come before every plain include/u,
  );
  assert.equal(readDsl4IncludeEntries({invalidate: [{condition: 'false', then: {}}]}), null);
  assert.equal(
    readDsl4IncludeEntries({
      include: ['a.k4.yml'],
      invalidate: [{condition: false, after: 'x.k4.yml', then: {include: 'b.k4.yml'}}],
    }),
    null,
  );
});

test('keeps an OFF section file in the graph without composing it, and composes it when ON', async () => {
  const off = await graphOf(sources(false));
  assert.deepEqual(off.discoveryOrder, ['main.k4.yml', 'well.k4.yml', 'haru.k4.yml']);
  assert.deepEqual(
    off.retainedNodes?.map((node) => node.sourcePath),
    ['ryoshi.k4.yml'],
  );
  assert.deepEqual(sceneIds(graphFrontend.parse(off, parseOptions)), ['well', 'haru']);

  const on = await graphOf(sources(true));
  assert.equal(on.retainedNodes, undefined);
  assert.deepEqual(sceneIds(graphFrontend.parse(on, parseOptions)), ['well', 'ryoshi', 'haru']);
});

test('rejects a cycle and a malformed section even while the section is OFF', async () => {
  const cyclic = {...sources(false), 'ryoshi.k4.yml': 'include: main.k4.yml\n'};
  await assert.rejects(graphOf(cyclic), (error: unknown) => {
    assert(error instanceof Dsl4SourceGraphError);
    assert.equal(error.code, 'K4-INCLUDE-CYCLE');
    return true;
  });
  const malformed = {
    ...sources(false),
    'main.k4.yml':
      "kamishibai: '4.0'\ninclude: [well.k4.yml]\ninvalidate:\n  - condition: false\n    then: {include: []}\n",
  };
  await assert.rejects(graphOf(malformed), (error: unknown) => {
    assert(error instanceof Dsl4SourceGraphError);
    assert.equal(error.code, 'K4-INCLUDE-001');
    return true;
  });
});

test('reads a top-level invalidate as an include declaration', () => {
  assert.equal(
    dsl4SourceDeclaresIncludes(
      "kamishibai: '4.0'\ninvalidate:\n  - condition: false\n    then: {include: [a.k4.yml]}\n",
    ),
    true,
  );
});

test('writes "use this part" around includeBlocks and reads it back as a top-level invalidate', () => {
  const blocks = createDsl4StructuredBlockSourceDeclaration({
    source: {kamishibai: '4.0', scenes: {opening: [{wait: 1}]}},
    form: 'runtime',
    hatId: 'hat',
    includeLabels: [
      'well.k4.yml',
      {condition: false, paths: ['ryoshi.k4.yml', 'utabito.k4.yml']},
      'haru.k4.yml',
    ],
  });
  const sections = Object.entries(blocks).filter(
    ([, block]) => canonicalDsl4AuthoringOpcode(String(block.opcode)) === `${prefix}useSection`,
  );
  assert.equal(sections.length, 1);
  const [sectionId, section] = sections[0]!;
  assert.deepEqual(section.fields.ENABLED, ['off', null]);
  const first = (section.inputs.SUBSTACK as [number, string])[1];
  assert.equal(blocks[first]!.parent, sectionId);
  const locations: [string, string][] = [];
  const yaml = readDsl4StructuredBlockSource(
    blocks,
    'hat',
    (input) => {
      assert(Array.isArray(input) && Array.isArray(input[1]));
      return input[1][1];
    },
    {
      resolveInclude: (id) =>
        String((blocks[id]!.inputs.LABEL as [number, [number, string]])[1][1]),
      onSourceLocation: (path, id) => locations.push([path.join('.'), id]),
    },
  );
  const read = parse(yaml);
  assert.deepEqual(read.include, ['well.k4.yml', 'haru.k4.yml']);
  assert.deepEqual(read.invalidate, [
    {
      condition: false,
      after: 'well.k4.yml',
      then: {include: ['ryoshi.k4.yml', 'utabito.k4.yml']},
    },
  ]);
  assert.deepEqual(Object.keys(read).slice(0, 3), ['kamishibai', 'include', 'invalidate']);
  assert(locations.some(([path, id]) => path === 'invalidate.0' && id === sectionId));
  assert(locations.some(([path, id]) => path === 'invalidate.0.then.include.0' && id === first));
});

test('rejects a section that mixes includeBlocks with definitions', () => {
  const blocks = createDsl4StructuredBlockSourceDeclaration({
    source: {kamishibai: '4.0', variables: {score: 1}, scenes: {opening: [{wait: 1}]}},
    form: 'runtime',
    hatId: 'hat',
    includeLabels: [{condition: true, paths: ['a.k4.yml']}],
  });
  const include = Object.keys(blocks).find((id) => blocks[id]!.opcode.endsWith('_includeBlocks'))!;
  const variable = Object.keys(blocks).find((id) => blocks[id]!.opcode.endsWith('_variable'))!;
  // Move the variable declaration under the include inside the section.
  const variableParent = blocks[variable]!.parent!;
  blocks[variableParent]!.next = blocks[variable]!.next;
  if (blocks[variable]!.next) blocks[blocks[variable]!.next!]!.parent = variableParent;
  blocks[include]!.next = variable;
  blocks[variable]!.parent = include;
  blocks[variable]!.next = null;
  assert.throws(
    () =>
      readDsl4StructuredBlockSource(
        blocks,
        'hat',
        (input) => (input as [number, [number, string]])[1][1],
        {resolveInclude: () => 'a.k4.yml'},
      ),
    /may contain only includeBlocks/u,
  );
});

test('authors an OFF section and its document into an SB3 that turns it on later', async () => {
  const graph = await graphOf(sources(false));
  const baseBytes = zipSync({
    'project.json': strToU8(
      JSON.stringify({
        targets: [{isStage: true, name: 'Stage', blocks: {}}],
        extensions: ['kubohiroyakamishibai4'],
      }),
    ),
  });
  const result = await authorDsl4BlockSourceGraphSb3({
    baseBytes,
    sourceGraph: graph,
    sourceFrontend: frontend,
  });
  assert(result.ok, JSON.stringify(result.diagnostics));
  const project = JSON.parse(strFromU8(unzipSync(result.bytes)['project.json']!));
  const blocks = project.targets[0].blocks as Record<
    string,
    {opcode: string; fields: Record<string, unknown>}
  >;
  const section = Object.values(blocks).find(
    (block) => canonicalDsl4AuthoringOpcode(block.opcode) === `${prefix}useSection`,
  );
  assert.deepEqual(section?.fields.ENABLED, ['off', null]);

  const extracted = extractDsl4BlockSourcesFromProject(project);
  const readBack = await createDsl4BlockSourceGraph(extracted);
  assert.equal(readBack.retainedNodes?.length, 1);
  assert.deepEqual(sceneIds(graphFrontend.parse(readBack, parseOptions)), ['well', 'haru']);

  // Turning the section on in the editor composes the kept document in its place.
  section!.fields.ENABLED = ['on', null];
  const enabled = await createDsl4BlockSourceGraph(extractDsl4BlockSourcesFromProject(project));
  assert.deepEqual(sceneIds(graphFrontend.parse(enabled, parseOptions)), [
    'well',
    'ryoshi',
    'haru',
  ]);
});

test('exports the documents an OFF section keeps along with the composed ones', async () => {
  const {planDsl4BlockSourceExport} = await import('../src/dsl4/block-source-export.js');
  const files = sources(false);
  const graph = await graphOf(files);
  const plan = planDsl4BlockSourceExport({
    blockSourceSet: {entryPath: 'main.k4.yml', sources: files},
    sourceGraph: {
      entryPath: graph.entryPath,
      nodes: graph.nodes as {sourcePath: string; canonicalSource: string}[],
      retainedNodes: graph.retainedNodes ?? [],
    },
    name: 'story',
  });
  assert(plan.files.some(({filename}) => filename === 'ryoshi.k4.yml'));
});
