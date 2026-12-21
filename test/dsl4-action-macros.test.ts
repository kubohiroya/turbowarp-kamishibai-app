import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import {test} from 'vitest';
import {parse, stringify} from 'yaml';

import schema from '../schema/dsl-4.schema.json' with {type: 'json'};
import {runCli} from '../src/builder/cli.js';
import {Dsl4BuildError} from '../src/builder/dsl4-build.js';
import {readSb3} from '../src/builder/sb3.js';
import {createDsl4ProductionSourceFrontend} from '../src/dsl4/production-source-frontend.js';
import {createDsl4SourceGraph} from '../src/dsl4/source-graph.js';
import {createDsl4SourceGraphFrontend} from '../src/dsl4/source-graph-frontend.js';
import {loadDsl4RuntimeComponent} from '../src/dsl4/runtime-artifact-loader.js';

const frontend = createDsl4ProductionSourceFrontend(schema, {actionMacrosEnabled: true});
const graphFrontend = createDsl4SourceGraphFrontend(frontend);
const graphLimits = {maxComposedSourceBytes: 16 * 1024};
const quiet = {stdout: {write: () => true}, stderr: {write: () => true}};
const declarations = {
  pause: {
    params: {time: 'number'},
    actions: [{wait: {seconds: {param: 'time'}}}],
  },
  reset: {params: {}, actions: [{wait: 0}]},
};
const scenes = {
  opening: [
    {include: {macro: 'reset'}},
    {include: {macro: 'pause', args: {time: 0.25}}},
    {include: {macro: 'pause', args: {time: {constant: 'long'}}}},
  ],
};
const story = {kamishibai: '4.0', constants: {long: 0.75}, scenes};
const source = stringify({...story, macros: declarations});
const fragment = stringify({macros: declarations});
const entry = stringify({...story, include: 'effects.k4.yml'});

function actionValues(result: ReturnType<typeof frontend.parse>) {
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  const scenes = result.storyDocument.scenes as {
    id: string;
    actions: {command: string; args: Record<string, unknown>}[];
  }[];
  return scenes.map(({actions}) => actions.map(({command, args}) => ({command, args})));
}

async function readGraph(main = entry, imported = fragment) {
  return createDsl4SourceGraph('story.k4.yml', {
    readSource: async (file) => (file === 'story.k4.yml' ? main : imported),
  });
}

test('compiles the same-file and imported forms to the same ordered values as handwritten commands', async () => {
  const handwritten = frontend.parse(
    stringify({
      kamishibai: '4.0',
      scenes: {opening: [{wait: 0}, {wait: 0.25}, {wait: 0.75}]},
    }),
  );
  const direct = frontend.parse(source);
  const split = graphFrontend.parse(await readGraph(), graphLimits);
  assert.deepEqual(actionValues(direct), actionValues(handwritten));
  assert.deepEqual(actionValues(split), actionValues(handwritten));
  assert.ok(split.ok);
  assert.equal(
    (split.storyDocument.metadata as Record<string, unknown>).narrativeControl,
    undefined,
  );
  const origins = split.storyDocument.sourceOrigins as Record<string, {sourceId: string}>;
  assert.ok(Object.values(origins).some((origin) => origin.sourceId === 'story.k4.yml'));
  const defaultFrontend = createDsl4ProductionSourceFrontend(schema);
  assert.equal(defaultFrontend.parse(source).ok, true);
  const disabled = createDsl4ProductionSourceFrontend(schema, {actionMacrosEnabled: false});
  assert.equal(disabled.parse(source).diagnostics[0]?.code, 'K4-MACRO-FLAG-001');
});

test('binds a caller row before entering a macro and forwards params', () => {
  const input = stringify({
    kamishibai: '4.0',
    macros: {
      inner: {
        params: {time: 'number', enabled: 'boolean'},
        actions: [
          {
            if: {
              condition: {param: 'enabled'},
              then: [{wait: {seconds: {param: 'time'}}}],
            },
          },
        ],
      },
      outer: {
        params: {time: 'number', enabled: 'boolean'},
        actions: [
          {
            repeat: {
              times: 2,
              as: 'row',
              do: [
                {
                  include: {
                    macro: 'inner',
                    args: {
                      time: {param: 'time'},
                      enabled: {param: 'enabled'},
                    },
                  },
                },
              ],
            },
          },
        ],
      },
    },
    scenes: {
      opening: [
        {
          forEach: {
            as: 'row',
            items: [
              {time: 0.25, enabled: true},
              {time: 0.75, enabled: false},
            ],
            do: [
              {
                include: {
                  macro: 'outer',
                  args: {
                    time: {ref: 'row.time'},
                    enabled: {ref: 'row.enabled'},
                  },
                },
              },
            ],
          },
        },
      ],
    },
  });
  const result = frontend.parse(input);
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  const actions = (
    result.storyDocument.scenes as {
      actions: {
        anchor?: string;
        args: {seconds?: number};
        narrative?: {decision?: {condition: boolean}};
      }[];
    }[]
  )[0]!.actions;
  const waits = actions.filter(({args}) => typeof args.seconds === 'number' && args.seconds > 0);
  assert.deepEqual(
    waits.map(({args}) => args.seconds),
    [0.25, 0.25, 0.75, 0.75],
  );
  assert.deepEqual(
    actions.flatMap(({narrative}) => (narrative?.decision ? [narrative.decision.condition] : [])),
    [true, true, false, false],
  );
  assert.deepEqual(frontend.parse(input), result);
});

test('projects invalid arguments back to the call and the imported definition', async () => {
  for (const [args, message] of [
    [{}, /Missing macro argument/],
    [{time: 0, other: 3}, /Unknown macro argument/],
    [{time: 'two'}, /type number/],
    [{time: {constant: 'absent'}}, /Unknown story constant/],
  ] as const) {
    const main = stringify({
      ...story,
      include: 'effects.k4.yml',
      scenes: {
        opening: [{include: {macro: 'pause', args}}],
      },
    });
    const result = graphFrontend.parse(await readGraph(main), graphLimits);
    assert.equal(result.ok, false);
    const diagnostic = result.diagnostics[0]!;
    assert.equal(diagnostic.code, 'K4-MACRO-ARGUMENT-001');
    assert.equal(diagnostic.sourceId, 'story.k4.yml');
    assert.match(diagnostic.message, message);
    assert.equal((diagnostic.related[0] as {sourceId?: string}).sourceId, 'effects.k4.yml');
  }
});

test('resolves an argument passed as a localized cue ID in a repeated call', async () => {
  const sources = new Map([
    [
      'story.k4.yml',
      stringify({
        kamishibai: '4.0',
        assets: {NarratorSkin: 'costume:Narrator'},
        actors: {Narrator: 'NarratorSkin'},
        localization: {default: 'en', tracks: {en: 'en.k4.yml'}},
        macros: {
          speak: {
            params: {line: 'string'},
            actions: [{'Narrator.say': {lineId: {param: 'line'}, seconds: 1}}],
          },
        },
        scenes: {
          opening: [
            {repeat: {times: 2, do: [{include: {macro: 'speak', args: {line: 'arrival'}}}]}},
          ],
        },
      }),
    ],
    ['en.k4.yml', 'lines: {opening: {arrival: {subtitle: Hello, voiceAsset: null}}}'],
  ]);
  const localizedFrontend = createDsl4ProductionSourceFrontend(schema, {
    actionMacrosEnabled: true,
    localizedStoryEnabled: true,
  });
  const graph = await createDsl4SourceGraph('story.k4.yml', {
    localizedStoryEnabled: true,
    readSource: async (file) => sources.get(file)!,
  });
  const result = createDsl4SourceGraphFrontend(localizedFrontend).parse(graph, graphLimits);
  assert.deepEqual(
    actionValues(result)[0]!
      .filter(({command}) => command === 'say')
      .map(({args}) => args.lineId),
    ['arrival', 'arrival'],
  );
});

test('rejects missing names, duplicate declarations, cycles and excessive expansion', async () => {
  const compileCall = (macro: string, macros: Record<string, unknown>, parseSource = frontend) =>
    parseSource.parse(
      stringify({
        kamishibai: '4.0',
        macros,
        scenes: {opening: [{include: {macro}}]},
      }),
    );
  const again = (macro: string) => ({params: {}, actions: [{include: {macro}}]});
  assert.equal(compileCall('missing', {}).diagnostics[0]?.code, 'K4-MACRO-UNDEFINED-001');
  assert.equal(compileCall('a', {a: again('a')}).diagnostics[0]?.code, 'K4-MACRO-CYCLE-001');
  assert.equal(
    compileCall('a', {a: again('b'), b: again('a')}).diagnostics[0]?.code,
    'K4-MACRO-CYCLE-001',
  );
  const limited = createDsl4ProductionSourceFrontend(schema, {
    actionMacrosEnabled: true,
    limits: {maxActionsPerScene: 2},
  });
  assert.equal(
    compileCall(
      'a',
      {
        a: {params: {}, actions: [{repeat: {times: 2, do: [{wait: 0}]}}]},
      },
      limited,
    ).diagnostics[0]?.code,
    'K4-NARRATIVE-LIMIT-001',
  );
  const chain = Object.fromEntries(
    Array.from({length: 18}, (_, i) => [
      `m${i}`,
      i < 17 ? again(`m${i + 1}`) : {params: {}, actions: [{wait: 0}]},
    ]),
  );
  assert.equal(compileCall('m0', chain).diagnostics[0]?.code, 'K4-NARRATIVE-LIMIT-001');
  await assert.rejects(
    readGraph(
      stringify({
        ...story,
        include: 'effects.k4.yml',
        macros: declarations,
      }),
    ),
    {code: 'K4-DECLARATION-DUPLICATE'},
  );
});

test('CLI validates, builds compiled playback, and round-trips both YAML layouts through block SB3', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dsl4-action-macros-'));
  try {
    const base = path.join(directory, 'base.sb3');
    const output = path.join(directory, 'story.sb3');
    const playback = path.join(directory, 'playback.sb3');
    const file = path.join(directory, 'story.k4.yml');
    const exportDirectory = path.join(directory, 'export');
    const project = {
      targets: [
        {
          isStage: true,
          name: 'Stage',
          variables: {},
          lists: {},
          broadcasts: {},
          blocks: {},
        },
      ],
      monitors: [],
      extensions: ['kubohiroyakamishibai4'],
    };
    await writeFile(base, zipSync({'project.json': strToU8(JSON.stringify(project))}));
    const controls = {keymaps: {production: {Space: 'navigation.nextAction'}}};
    await writeFile(path.join(directory, 'effects.k4.yml'), fragment);
    for (const [index, input] of [source, entry].entries()) {
      await writeFile(file, stringify({...parse(input), controls}));
      const validation = ['validate-dsl4', '--input', file];
      const disabled = await runCli([...validation, '--no-action-macros'], quiet);
      assert.ok(disabled && 'ok' in disabled && !disabled.ok);
      const validated = await runCli(
        index ? validation : [...validation, '--action-macros'],
        quiet,
      );
      assert.ok(validated && 'ok' in validated && validated.ok);
      const authored = await runCli(
        ['author-block-dsl', '--input', file, '--base', base, '--output', output],
        quiet,
      );
      assert.ok(authored && 'ok' in authored && authored.ok);
      // A call without args is written as {}, which the JSON form editor can open.
      const authoredProject = JSON.parse(
        strFromU8(unzipSync(await readFile(output))['project.json']!),
      ) as {
        targets: {blocks: Record<string, {opcode?: string; inputs?: Record<string, unknown>}>}[];
      };
      const callArgs = authoredProject.targets
        .flatMap(({blocks}) => Object.values(blocks))
        .filter(({opcode}) => opcode?.endsWith('includeMacro'))
        .map(({inputs}) => JSON.parse(JSON.stringify(inputs!.ARGS))[1][1] as string);
      assert.deepEqual(
        callArgs.map((value) => JSON.parse(value)),
        [{}, {time: 0.25}, {time: {constant: 'long'}}],
      );
      const exported = path.join(exportDirectory, String(index));
      await mkdir(exported, {recursive: true});
      const result = await runCli(
        ['export-block-dsl', '--input', output, '--output-dir', exported],
        quiet,
      );
      assert.ok(result && 'entryPath' in result && 'files' in result && 'outputPath' in result);
      const bytes = await readFile(String(result.outputPath));
      const entry = result.files.find((file) => file.sourcePath === result.entryPath);
      assert.ok(entry);
      const contents = index === 0 ? {[entry.path]: bytes} : unzipSync(bytes);
      const yaml = parse(strFromU8(contents[entry.path]!));
      assert.deepEqual(yaml.scenes, scenes);
      if (index === 0) assert.deepEqual(yaml.macros, declarations);
      else {
        assert.equal(yaml.macros, undefined);
        const includes = Array.isArray(yaml.include) ? yaml.include : [yaml.include];
        assert.equal(includes.length, 1);
        const imported = parse(
          strFromU8(contents[path.posix.join(path.posix.dirname(entry.path), includes[0])]!),
        );
        assert.deepEqual(imported.macros, declarations);
      }
    }
    const build = [
      'build-dsl4',
      '--base',
      base,
      '--project-root',
      directory,
      '--source',
      'story.k4.yml',
      '--output',
      playback,
      '--control-profile',
      'production',
      '--channel',
      'bundled',
    ];
    await assert.rejects(
      runCli(build, quiet),
      (error) => error instanceof Dsl4BuildError && error.code === 'K4-MACRO-RUNTIME-001',
    );
    await runCli([...build, '--distribution-profile', 'compiled'], quiet);
    const {project: compiledProject} = readSb3(await readFile(playback));
    const standardFrontend = createDsl4ProductionSourceFrontend(schema);
    const loaded = await loadDsl4RuntimeComponent(compiledProject, standardFrontend, {
      maxSourceBytes: 16 * 1024,
      maxAssetFiles: 10,
      maxTotalAssetBytes: 16 * 1024,
      subtleCrypto: webcrypto.subtle,
    });
    assert.ok(loaded.ok, JSON.stringify(loaded.diagnostics));
    assert.ok('storyDocument' in loaded);
    const playbackActions = (
      loaded.storyDocument as {
        scenes: {actions: {args: {seconds: number}}[]}[];
      }
    ).scenes[0]!.actions;
    assert.deepEqual(
      playbackActions.map(({args}) => args.seconds),
      [0, 0.25, 0.75],
    );
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('rejects an anchor inside a macro body, because each call would expand it separately', () => {
  const result = frontend.parse(
    stringify({
      kamishibai: '4.0',
      macros: {
        pause: {
          params: {time: 'number'},
          actions: [{wait: {seconds: {param: 'time'}, anchor: 'pause'}}],
        },
      },
      scenes: {
        opening: [{include: {macro: 'pause', args: {time: 0.25}}}],
      },
    }),
  );
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(({code}) => code === 'K4-ANCHOR-MACRO-001'));
});
