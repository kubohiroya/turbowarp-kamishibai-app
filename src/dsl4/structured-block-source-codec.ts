import {
  dsl4TextInterpolationFormats,
  dsl4TextInterpolationLimits,
  evaluateDsl4TextInterpolation,
  isDsl4TextInterpolation,
  type Dsl4TextExpression,
  type Dsl4TextValue,
} from './text-interpolation.js';
import {isDsl4ActorCoreSourceAction, isDsl4ReservedCustomActionName} from './action-registry.js';
import {dsl4StandardProductionFeatureFlags as standard} from './feature-flags.js';
import {dsl4BlockAuthoringIconSvg} from './authoring-icon.js';
import {dsl4AuthoringPaletteGroups, withDsl4PaletteGroups} from './block-palette-i18n.js';
import {parse, stringify} from 'yaml';
import {isDsl4ConstantReference} from './story-constants.js';
import {
  Dsl4IncludeEntriesError,
  dsl4IncludePaths,
  writeDsl4IncludeEntries,
} from './source-include-entries.js';
import type {Dsl4IncludeEntry} from './source-include-entries.js';
import {collectDsl4LocalizedSayLines} from './localized-story-validation.js';
import {dsl4EmbeddedYamlDocumentRelationReference} from './embedded-yaml-identity.js';
import {dsl4SceneRelationTarget} from './scene-relation-declarations.js';
import {
  appendDsl4SectionAuthoringState,
  restoreDsl4SectionBlocks,
} from './block-source-section-state.js';
import type {Dsl4SectionAuthoringState} from './block-source-section-state.js';
import {createDsl4NarrativeBlockDefinitions, dsl4NarrativeBlockInputs} from './narrative-blocks.js';

import {
  canonicalDsl4AuthoringOpcode,
  canonicalizeDsl4AuthoringBlocks,
  dsl4BlockAuthoringExtensionId,
  Dsl4BlockSourceError,
  dsl4ConfigBlockSourceHatOpcode,
  dsl4LabeledBlockSourceHatOpcode,
  dsl4RuntimeMenuIdentity,
  dsl4RuntimeOpcodePrefix,
  formDsl4AuthoringBlocks,
  isDsl4ConfigBlockSourceHat,
  isDsl4IncludeBlocks,
  isDsl4LabeledBlockSourceHat,
  type Dsl4BlockOpcodeForm,
  type Dsl4DeclarationSpelling,
} from './block-source-shared.js';
import {dsl4CoreActionManifest} from './core-action-manifest.js';
import {dsl4VideoControlValueFields} from './video-source.js';
import {
  dsl4TurboWarpActionBlockSpecs,
  coreActionCommandForBlock,
  sourceValueForDsl4CoreActionBlock,
} from './core-action-block-codec.js';

export {
  dsl4BlockAuthoringExtensionId,
  dsl4ConfigBlockSourceHatOpcode,
  dsl4LabeledBlockSourceHatOpcode,
};

const dsl4BlockAuthoringEditorIcon =
  'data:image/svg+xml,' + encodeURIComponent(dsl4BlockAuthoringIconSvg);
export const dsl4ConfigDefinitionKeys = new Set([
  'controls',
  'titleScreen',
  'ending',
  'viewport',
  'assets',
  'cover',
  'textStyles',
  'variables',
  'loading',
  'recognition',
  'actors',
]);
export const dsl4IncludeBlocksOpcode = `${dsl4BlockAuthoringExtensionId}_includeBlocks`;
export const dsl4BlockAuthoringDefaultFeatureFlags = Object.freeze({sourceSections: true});
const prefix = `${dsl4BlockAuthoringExtensionId}_`;
/** The "use this part" menu value of a story constant: `constant:<name>`. */
export const dsl4SectionConstantPrefix = 'constant:';
/** The "use this part" menu value of an `invalidate` condition. */
export function dsl4SectionMenuValue(condition: boolean | {constant: string}): string {
  return typeof condition === 'boolean'
    ? condition
      ? 'on'
      : 'off'
    : `${dsl4SectionConstantPrefix}${condition.constant}`;
}
const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype']);
type DefinitionSpec = {
  opcode: string;
  path: readonly string[];
  defaultName?: string;
  defaultValue: string;
};
const definitionSpecs: readonly DefinitionSpec[] = [
  {opcode: 'asset', path: ['assets'], defaultName: 'Backdrop', defaultValue: '"backdrop"'},
  {
    opcode: 'control',
    path: ['controls', 'keymaps'],
    defaultName: 'production',
    defaultValue: '{"Space":"navigation.nextAction"}',
  },
  {opcode: 'actor', path: ['actors'], defaultName: 'Actor', defaultValue: '"ActorIdle"'},
  {opcode: 'textStyle', path: ['textStyles'], defaultName: 'title', defaultValue: '{"size":24}'},
  {opcode: 'variable', path: ['variables'], defaultName: 'score', defaultValue: '0'},
  {opcode: 'constant', path: ['constants'], defaultName: 'useScene', defaultValue: 'true'},
  {
    opcode: 'macro',
    path: ['macros'],
    defaultName: 'commonEffect',
    defaultValue: '{"params":{},"actions":[]}',
  },
  {opcode: 'titleScreen', path: ['titleScreen'], defaultValue: '{}'},
  {opcode: 'ending', path: ['ending'], defaultValue: '{"card":{}}'},
  {opcode: 'cover', path: ['cover'], defaultValue: '{"backdrop":"Backdrop"}'},
  {
    opcode: 'loading',
    path: ['loading'],
    defaultValue: '{"backdrop":"Backdrop","costumes":["Loading"]}',
  },
  {opcode: 'recognition', path: ['recognition'], defaultValue: '{}'},
  {
    opcode: 'viewport',
    path: ['viewport'],
    defaultValue: '{"width":480,"height":360,"fit":"contain"}',
  },
  {
    // Belongs to a language document, beside its lines and labels.
    opcode: 'localizedPoseGuide',
    path: ['poseGuides'],
    defaultName: 'pose',
    defaultValue: '{"title":"Copy the pose"}',
  },
];
const definitionByOpcode = new Map(
  definitionSpecs.map((spec) => [`${prefix}${spec.opcode}`, spec]),
);
/** The top-level story key a definition block writes, or undefined for any other block. */
export function dsl4DefinitionKey(
  canonicalOpcode: string,
  readPath: () => string,
): string | undefined {
  if (canonicalOpcode !== `${prefix}property`)
    return definitionByOpcode.get(canonicalOpcode)?.path[0];
  try {
    const path: unknown = JSON.parse(readPath());
    return Array.isArray(path) && typeof path[0] === 'string' ? path[0] : undefined;
  } catch {
    return undefined;
  }
}
const specs = new Map(dsl4TurboWarpActionBlockSpecs.map((spec) => [spec.command, spec]));
const scalarFields: Readonly<Record<string, string>> = {
  stage: 'backdrop',
  bgm: 'sound',
  sound: 'sound',
  wait: 'seconds',
  stopBgm: 'seconds',
  setBgmVolume: 'volume',
  broadcastMessageAndWait: 'message',
  goto: 'scene',
  branch: 'branch',
  toggleVariable: 'name',
  setSkin: 'skin',
  setLayer: 'layer',
  setTransparency: 'transparency',
};
const argumentFields: Readonly<Record<string, string>> = {
  ID: 'id',
  FADEIN: 'fadeIn',
  FADEOUT: 'fadeOut',
  WIDTH: 'width',
  HEIGHT: 'height',
  PLANE: 'plane',
  ZINDEX: 'zIndex',
  OPERATION: 'operation',
  BACKDROP: 'backdrop',
  SOUND: 'sound',
  SECONDS: 'seconds',
  VOLUME: 'volume',
  MESSAGE: 'message',
  EFFECT: 'effect',
  SCOPE: 'scope',
  HOLD: 'holdSeconds',
  PARAMS: 'params',
  SCENE: 'scene',
  BRANCH: 'branch',
  NAME: 'name',
  VALUE: 'value',
  BY: 'by',
  ROUTES: 'routes',
  OPTIONS: 'options',
  SKIN: 'skin',
  X: 'x',
  Y: 'y',
  SCALE: 'scale',
  ROTATION: 'rotation',
  DIRECTION: 'direction',
  EASING: 'easing',
  LAYER: 'layer',
  STEPS: 'steps',
  TEXT: 'text',
  STYLE: 'style',
};
const optionalInputs: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  show: {ROTATION: 'rotation', DIRECTION: 'direction'},
  stopBgm: {SECONDS: 'seconds'},
  setBgmVolume: {SECONDS: 'seconds'},
  moveTo: {EASING: 'easing'},
  setText: {STYLE: 'style'},
};
const jsonInputs = new Set(['ROUTES', 'OPTIONS', 'STEPS', 'PARAMS']);

type Block = {
  opcode: string;
  next: string | null;
  parent: string | null;
  inputs: Record<string, unknown>;
  fields: Record<string, unknown>;
  shadow: boolean;
  topLevel: boolean;
  x?: number;
  y?: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string, blockId?: string): never {
  throw new Dsl4BlockSourceError(
    'K4-BLOCK-SOURCE-GRAPH-001',
    message,
    blockId === undefined ? {} : {blockId},
  );
}

function json(value: unknown): string {
  const result = JSON.stringify(value);
  if (result === undefined) fail('Source value cannot be represented as JSON');
  return result;
}

const menuIdentity = dsl4RuntimeMenuIdentity;

function parseJson(value: unknown, blockId?: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(value), (key, child: unknown) => {
      if (forbiddenKeys.has(key)) fail('Source JSON contains a forbidden mapping key', blockId);
      return child;
    });
  } catch (cause) {
    throw new Dsl4BlockSourceError(
      'K4-BLOCK-SOURCE-FRAGMENT-001',
      'Structured source JSON is invalid',
      {cause, ...(blockId === undefined ? {} : {blockId})},
    );
  }
  const pending = [{value: parsed, depth: 0}];
  let count = 0;
  while (pending.length) {
    const item = pending.pop()!;
    if (++count > 4096 || item.depth > 64)
      fail('Structured source JSON exceeds its limit', blockId);
    if (typeof item.value === 'object' && item.value !== null) {
      for (const child of Object.values(item.value))
        pending.push({value: child, depth: item.depth + 1});
    }
  }
  return parsed;
}

type PoseStep = {pose: string; skin?: string; sound?: string};

/** Only plain `{steps}` pose actions fit the C-block; anything else keeps the JSON STEPS block. */
function isPoseStepList(value: unknown): value is {steps: PoseStep[]} {
  if (!isRecord(value) || Object.keys(value).some((key) => key !== 'steps')) return false;
  const {steps} = value;
  return (
    Array.isArray(steps) &&
    steps.length > 0 &&
    steps.every(
      (step) =>
        isRecord(step) &&
        typeof step.pose === 'string' &&
        Object.entries(step).every(
          ([key, field]) =>
            ['pose', 'skin', 'sound'].includes(key) &&
            typeof field === 'string' &&
            (key === 'pose' || field.trim() !== ''),
        ),
    )
  );
}

/** Whether an opcode, in any spelling, is a Block Script declaration or one of its menus. */
export function isDsl4StructuredSourceOpcode(opcode: unknown): boolean {
  return typeof opcode === 'string' && canonicalDsl4AuthoringOpcode(opcode).startsWith(prefix);
}

export function createDsl4LocalizedBlockMenus(source: unknown) {
  let value: unknown;
  if (typeof source === 'string') {
    try {
      value = parse(source, {maxAliasCount: 0});
    } catch {
      // No choices until an editable story has a valid canonical source.
    }
  }
  const scenes = isRecord(value) && isRecord(value.scenes) ? value.scenes : {};
  const assets = isRecord(value) && isRecord(value.assets) ? value.assets : {};
  const {lines, labels} = collectDsl4LocalizedSayLines(value);
  return {
    localizedScenes: Object.keys(scenes).sort(),
    localizedLines: [...new Set(lines.map(({lineId}) => lineId))].sort(),
    localizedLabels: [...new Set(labels.map(({labelId}) => labelId))].sort(),
    localizedVoiceAssets: Object.entries(assets)
      .filter(([, asset]) => asset === 'sound' || (isRecord(asset) && asset.kind === 'sound'))
      .map(([id]) => id)
      .sort(),
  };
}

export const dsl4LocalizedNoVoice = ' ';

function encodeLocalizedBlockText(text: string) {
  return text.replace(/[\\\r\n]/gu, (character) => {
    if (character === '\r') return '\\r';
    if (character === '\n') return '\\n';
    return '\\\\';
  });
}

function decodeLocalizedBlockText(text: string) {
  return text.replace(/\\([\\nr])/gu, (_, escape: string) => {
    if (escape === 'r') return '\r';
    if (escape === 'n') return '\n';
    return '\\';
  });
}

/** Pure declarations shared by authored extensions and isolated read-only previews. */
export function createDsl4BlockAuthoringInfo({
  sourceSections = dsl4BlockAuthoringDefaultFeatureFlags.sourceSections,
  narrativeControlEnabled = standard.dsl4NarrativeControl,
  actionMacrosEnabled = standard.dsl4ActionMacros,
  referenceViews = true,
  localizedStoryEnabled = standard.dsl4LocalizedStory,
}: {
  sourceSections?: boolean;
  narrativeControlEnabled?: boolean;
  actionMacrosEnabled?: boolean;
  referenceViews?: boolean;
  localizedStoryEnabled?: boolean;
} = {}) {
  if (typeof sourceSections !== 'boolean') throw new TypeError('sourceSections must be boolean');
  if (typeof narrativeControlEnabled !== 'boolean')
    throw new TypeError('narrativeControlEnabled must be boolean');
  if (typeof referenceViews !== 'boolean') throw new TypeError('referenceViews must be boolean');
  const stringArgument = (defaultValue: string) => ({type: 'string', defaultValue});
  const definitions = [
    {
      opcode: 'kamishibai',
      ...(referenceViews ? {hideFromPalette: true} : {}),
      blockType: 'hat',
      text: 'kamishibai [VERSION] [LABEL]',
      isEdgeActivated: false,
      arguments: {VERSION: stringArgument('4.0'), LABEL: stringArgument('')},
    },
    {
      opcode: 'kamishibaiConfig',
      ...(referenceViews ? {hideFromPalette: true} : {}),
      blockType: 'hat',
      text: 'kamishibaiConfig [LABEL]',
      isEdgeActivated: false,
      arguments: {LABEL: stringArgument('')},
    },
    {
      opcode: 'includeBlocks',
      ...(referenceViews ? {hideFromPalette: true} : {}),
      blockType: 'command',
      text: 'includeBlocks [LABEL]',
      arguments: {LABEL: stringArgument('')},
    },
    {
      opcode: 'property',
      blockType: 'command',
      hideFromPalette: true,
      text: 'story property [PATH] = JSON [VALUE]',
      arguments: {PATH: stringArgument('["kamishibai"]'), VALUE: stringArgument('"4.0"')},
    },
    ...definitionSpecs
      .filter(
        (spec) =>
          (spec.opcode !== 'macro' || actionMacrosEnabled) &&
          (spec.opcode !== 'localizedPoseGuide' || localizedStoryEnabled),
      )
      .map((spec) => ({
        opcode: spec.opcode,
        blockType: 'command',
        blockIconURI: dsl4BlockAuthoringEditorIcon,
        text: `${spec.opcode}${spec.defaultName === undefined ? '' : ' [NAME]'} = JSON [VALUE]`,
        arguments: {
          ...(spec.defaultName === undefined ? {} : {NAME: stringArgument(spec.defaultName)}),
          VALUE: stringArgument(spec.defaultValue),
        },
      })),
    {
      opcode: 'scene',
      blockType: 'command',
      branchCount: 1,
      blockIconURI: dsl4BlockAuthoringEditorIcon,
      text: 'scene [SCENE] extra settings [PROPERTIES]',
      arguments: {SCENE: stringArgument('opening'), PROPERTIES: stringArgument('{}')},
      scriptRelations: dsl4SceneRelationTarget,
    },
    {
      // The body of an action fragment document; a scene includes it with includeActions.
      opcode: 'actionFragment',
      blockType: 'command',
      branchCount: 1,
      blockIconURI: dsl4BlockAuthoringEditorIcon,
      text: 'action fragment',
    },
    {
      opcode: 'includeActions',
      blockType: 'command',
      text: 'include action fragment [LABEL]',
      arguments: {LABEL: stringArgument('')},
    },
    {
      opcode: 'useSection',
      blockType: 'command',
      branchCount: 1,
      hideFromPalette: !sourceSections,
      color1: '#6b7280',
      color2: '#59616d',
      color3: '#454d59',
      text: 'use this part [ENABLED]',
      arguments: {ENABLED: {type: 'string', menu: 'sectionEnabled', defaultValue: 'on'}},
    },
    {
      opcode: 'actionOptions',
      blockType: 'command',
      branchCount: 1,
      text: 'action options JSON [PROPERTIES]',
      arguments: {PROPERTIES: stringArgument('{"arguments":{}}')},
    },
    {
      opcode: 'poseSteps',
      blockType: 'command',
      branchCount: 1,
      text: 'recognize actor [TARGET] pose steps',
      arguments: {TARGET: stringArgument('Actor')},
    },
    {
      opcode: 'poseStep',
      blockType: 'command',
      text: 'pose [POSE] skin [SKIN] sound [SOUND]',
      arguments: {
        POSE: stringArgument('pose'),
        SKIN: stringArgument(''),
        SOUND: stringArgument(''),
      },
    },
    ...(localizedStoryEnabled
      ? [
          {
            opcode: 'localizationSettings',
            blockType: 'command',
            branchCount: 1,
            text: 'languages, default [DEFAULT]',
            arguments: {DEFAULT: stringArgument('ja')},
          },
          {
            opcode: 'localizationTrack',
            blockType: 'command',
            text: 'language [LOCALE] script [DOCUMENT]',
            arguments: {
              LOCALE: stringArgument('en'),
              DOCUMENT: {type: 'string', menu: 'embeddedYamlIncludeDocuments'},
            },
            scriptRelations: dsl4EmbeddedYamlDocumentRelationReference,
          },
          {
            opcode: 'localizedSceneLines',
            blockType: 'command',
            branchCount: 1,
            text: 'dialogue for scene [SCENE]',
            arguments: {SCENE: {type: 'string', menu: 'localizedScenes'}},
          },
          {
            opcode: 'localizedLine',
            blockType: 'command',
            text: 'line [LINE] subtitle [SUBTITLE] mode [MODE] voice asset [VOICE]',
            arguments: {
              LINE: {type: 'string', menu: 'localizedLines'},
              SUBTITLE: stringArgument(''),
              MODE: {type: 'string', menu: 'localizedSubtitleModes'},
              VOICE: {type: 'string', menu: 'localizedVoiceAssets'},
            },
          },
          {
            opcode: 'localizedSceneLabels',
            blockType: 'command',
            branchCount: 1,
            text: 'labels for scene [SCENE]',
            arguments: {SCENE: {type: 'string', menu: 'localizedScenes'}},
          },
          {
            opcode: 'localizedLabel',
            blockType: 'command',
            text: 'label [LABEL] text [TEXT]',
            arguments: {
              LABEL: {type: 'string', menu: 'localizedLabels'},
              TEXT: stringArgument(''),
            },
          },
          {
            opcode: 'setTextLabel',
            blockType: 'command',
            text: 'set text actor [TARGET] to label ID [LABEL] style [STYLE] anchor [ANCHOR]',
            arguments: {
              TARGET: stringArgument('StairsLabel'),
              LABEL: stringArgument('takeStairs'),
              STYLE: stringArgument('ChoiceLabel'),
              ANCHOR: stringArgument(''),
            },
          },
          {
            opcode: 'sayLine',
            blockType: 'command',
            text: 'actor [TARGET] say line ID [LINE] wait for [WAIT] options JSON [OPTIONS]',
            arguments: {
              TARGET: stringArgument('Narrator'),
              LINE: stringArgument('arrival'),
              WAIT: stringArgument('advance'),
              OPTIONS: stringArgument('{}'),
            },
          },
        ]
      : []),
    ...createDsl4NarrativeBlockDefinitions(narrativeControlEnabled).map((block) =>
      ['narrativeForEach', 'narrativeLogicList'].includes(block.opcode)
        ? {...block, blockIconURI: dsl4BlockAuthoringEditorIcon}
        : block,
    ),
    {
      opcode: 'customAction',
      blockType: 'command',
      text: 'actor [TARGET] custom action [COMMAND] arguments JSON [ARGUMENTS] anchor [ANCHOR]',
      arguments: {
        TARGET: stringArgument('Actor'),
        COMMAND: stringArgument('action'),
        ARGUMENTS: stringArgument('{}'),
        ANCHOR: stringArgument(''),
      },
    },
    ...(actionMacrosEnabled
      ? [
          {
            opcode: 'includeMacro',
            blockType: 'command',
            text: 'include macro [MACRO] arguments JSON [ARGS]',
            // An empty object keeps the argument readable by the JSON form editor; it means no args.
            arguments: {MACRO: stringArgument('commonEffect'), ARGS: stringArgument('{}')},
          },
        ]
      : []),
  ];
  return withDsl4PaletteGroups(
    {
      id: dsl4BlockAuthoringExtensionId,
      name: 'Kamishibai Block Script (legacy)',
      blockIconURI: dsl4BlockAuthoringEditorIcon,
      menus: {
        ...(localizedStoryEnabled
          ? {
              localizedSubtitleModes: {
                acceptReporters: false,
                items: [
                  {text: 'Text', value: 'text'},
                  {text: 'Off', value: 'off'},
                ],
              },
            }
          : {}),
        sectionEnabled: {
          acceptReporters: false,
          items: [
            {text: '✅ on', value: 'on'},
            {text: '🚫 off', value: 'off'},
          ],
        },
      },
      color1: '#7b4ba8',
      color2: '#683f8f',
      color3: '#563375',
      blocks: definitions,
    },
    dsl4AuthoringPaletteGroups,
    dsl4BlockAuthoringIconSvg,
  );
}

function hasLineBreak(value: unknown): boolean {
  if (typeof value === 'string') return /[\r\n]/u.test(value);
  return typeof value === 'object' && value !== null && Object.values(value).some(hasLineBreak);
}

/** Convert validated source into scene substacks containing the existing runtime action blocks. */
export function createDsl4StructuredBlockSourceDeclaration({
  source,
  form,
  hatId,
  label = '',
  includeLabels = [],
  idPrefix = 'dsl4SourceBlock',
  sectionState,
  version = source.kamishibai ?? '4.0',
  simpleSpeech = true,
  textSafeLiterals = false,
  declarations = 'unified',
  actorsInSettings = true,
}: {
  source: Record<string, unknown>;
  form: Dsl4BlockOpcodeForm;
  hatId: string;
  label?: string;
  /** Include targets by document label; a section becomes "use this part" around them. */
  includeLabels?: readonly Dsl4IncludeEntry[];
  idPrefix?: string;
  sectionState?: Dsl4SectionAuthoringState | undefined;
  version?: unknown;
  simpleSpeech?: boolean;
  textSafeLiterals?: boolean;
  /** `legacy` keeps the retired extension's spelling for a base whose runtime predates the merge. */
  declarations?: Dsl4DeclarationSpelling;
  /** `false` keeps actors under the story hat, for a runtime or a view that expects them there. */
  actorsInSettings?: boolean;
}): Record<string, Block> {
  if (sectionState) {
    const restored = restoreDsl4SectionBlocks(
      sectionState,
      hatId,
      idPrefix,
      label,
      source,
      dsl4IncludePaths(includeLabels).map(({path}) => path),
    ) as Record<string, Block>;
    if (declarations === 'unified') formDsl4AuthoringBlocks(restored, form);
    return restored;
  }
  const runtimePrefix = dsl4RuntimeOpcodePrefix(form);
  const blocks: Record<string, Block> = {};
  let serial = 0;
  function add(opcode: string, values: Record<string, unknown> = {}): string {
    let id = `${idPrefix}${++serial}`;
    if (id === hatId) id = `${idPrefix}${++serial}`;
    blocks[id] = {
      opcode,
      next: null,
      parent: null,
      inputs: Object.fromEntries(
        Object.entries(values).map(([name, value]) => [
          name,
          [
            1,
            // Scratch keeps every primitive's value as text; a number here breaks the editor's XML.
            [typeof value === 'number' ? 4 : 10, String(value)],
          ],
        ]),
      ),
      fields: {},
      shadow: false,
      topLevel: false,
    };
    return id;
  }
  function connect(parent: string, child: string, branch = false) {
    blocks[child]!.parent = parent;
    if (branch) blocks[parent]!.inputs.SUBSTACK = [2, child];
    else blocks[parent]!.next = child;
  }
  function action(sourceAction: Record<string, unknown>): string {
    const [sourceCommand = ''] = Object.keys(sourceAction);
    const separator = sourceCommand.lastIndexOf('.');
    const command = sourceCommand.slice(separator + 1);
    const target = separator < 0 ? null : sourceCommand.slice(0, separator);
    const value = sourceAction[sourceCommand];
    if (sourceCommand === 'include' && isRecord(value) && Object.hasOwn(value, 'actions')) {
      if (typeof value.actions !== 'string' || Object.keys(value).length !== 1)
        fail('An action fragment include requires one document label');
      return add(`${prefix}includeActions`, {LABEL: value.actions});
    }
    if (sourceCommand === 'include') {
      if (!isRecord(value) || typeof value.macro !== 'string')
        fail('Action include requires a macro name');
      return add(`${prefix}includeMacro`, {
        MACRO: value.macro,
        ARGS: Object.hasOwn(value, 'args') ? json(value.args) : '{}',
      });
    }
    if (command === 'invalidate') {
      if (
        version !== '4.0' ||
        !isRecord(value) ||
        !(typeof value.condition === 'boolean' || isDsl4ConstantReference(value.condition)) ||
        !Array.isArray(value.then) ||
        Object.keys(value).some((key) => !['condition', 'then'].includes(key))
      )
        fail(
          'Invalidation requires a static boolean or story constant condition and an action sequence',
        );
      const id = add(`${prefix}useSection`);
      blocks[id]!.fields = {ENABLED: [dsl4SectionMenuValue(value.condition), null]};
      let previous = id;
      for (const child of value.then) {
        if (!isRecord(child)) fail('Invalidation body action must be a mapping');
        const next = action(child);
        blocks[next]!.parent = previous;
        if (previous === id) blocks[id]!.inputs.SUBSTACK = [2, next];
        else blocks[previous]!.next = next;
        previous = next;
      }
      return id;
    }
    if (['if', 'repeat', 'forEach'].includes(command)) {
      if (version !== '4.0' || !isRecord(value))
        fail(
          'Narrative controls require a 4.0 declaration; replace the experimental 4.1 version and validate with --narrative-control',
        );
      const opcode = {if: 'narrativeIf', repeat: 'narrativeRepeat', forEach: 'narrativeForEach'}[
        command
      ]!;
      const values =
        command === 'if'
          ? {CONDITION: json(value.condition)}
          : command === 'repeat'
            ? {TIMES: value.times, AS: value.as ?? ''}
            : {ITEMS: json(value.items), AS: value.as};
      const id = add(`${prefix}${opcode}`, values);
      if (command === 'if') attachNode(id, 'CONDITION', value.condition);
      for (const [name, branch] of command === 'if'
        ? [
            ['then', 'SUBSTACK'],
            ['else', 'SUBSTACK2'],
          ]
        : [['do', 'SUBSTACK']]) {
        const list = value[name!] ?? [];
        if (!Array.isArray(list)) fail('Narrative body must be an action sequence');
        let previous = id;
        for (const child of list) {
          if (!isRecord(child)) fail('Narrative body action must be a mapping');
          const next = action(child);
          blocks[next]!.parent = previous;
          if (previous === id) blocks[id]!.inputs[branch!] = [2, next];
          else blocks[previous]!.next = next;
          previous = next;
        }
      }
      return id;
    }
    if (
      target !== null &&
      command === 'say' &&
      isRecord(value) &&
      typeof value.lineId === 'string'
    ) {
      const {lineId, waitFor, ...options} = value;
      return add(`${prefix}sayLine`, {
        TARGET: target,
        LINE: lineId,
        WAIT: waitFor ?? '',
        OPTIONS: json(options),
      });
    }
    if (
      target !== null &&
      command === 'setText' &&
      isRecord(value) &&
      typeof value.labelId === 'string'
    ) {
      const id = add(`${prefix}setTextLabel`, {
        TARGET: target,
        LABEL: value.labelId,
        STYLE: typeof value.style === 'string' ? value.style : '',
        ANCHOR: value.anchor ?? value.stableId ?? '',
      });
      if (isRecord(value.style)) attachNode(id, 'STYLE', value.style);
      return id;
    }
    // A block's text input cannot hold line breaks, so such an expression stays whole as JSON.
    const multilineText =
      textSafeLiterals &&
      isRecord(value) &&
      isDsl4TextInterpolation(value.text) &&
      hasLineBreak(value.text);
    const blockCommand =
      (command === 'say' || command === 'think') &&
      isRecord(value) &&
      !multilineText &&
      (simpleSpeech || isDsl4TextInterpolation(value.text)) &&
      (typeof value.text === 'string' || isDsl4TextInterpolation(value.text)) &&
      typeof value.seconds === 'number' &&
      Object.keys(value).every((key) => key === 'text' || key === 'seconds')
        ? `${command}Text`
        : command;
    if (command === 'pose' && target !== null && isPoseStepList(value)) {
      const id = add(`${prefix}poseSteps`, {TARGET: target});
      let previous = id;
      for (const step of value.steps) {
        const next = add(`${prefix}poseStep`, {
          POSE: step.pose,
          SKIN: step.skin ?? '',
          SOUND: step.sound ?? '',
        });
        connect(previous, next, previous === id);
        previous = next;
      }
      return id;
    }
    const spec = specs.get(blockCommand);
    if (!spec || (target !== null && !isDsl4ActorCoreSourceAction(command, value))) {
      if (!isRecord(value)) fail(`Invalid custom action ${sourceCommand}`);
      return add(`${prefix}customAction`, {
        TARGET: target,
        COMMAND: command,
        ARGUMENTS: json(value.arguments ?? {}),
        ANCHOR: value.anchor ?? value.stableId ?? '',
      });
    }
    const primary = scalarFields[command];
    let args =
      isRecord(value) &&
      !(primary && Object.keys(value).length === 1 && Object.hasOwn(value, 'ref'))
        ? {...value}
        : primary
          ? {[primary]: value}
          : {};
    if (spec.arguments.some(({name}) => name === 'ROUTES') && !Object.hasOwn(args, 'routes')) {
      args = {routes: args};
    }
    const extras = {...args};
    const inputs: Record<string, unknown> = {};
    let textFormat = 'plain';
    for (const argument of spec.arguments) {
      const name = argument.name;
      const field = argumentFields[name] ?? '';
      if (name === 'TARGET') inputs[name] = target;
      else if (command === 'transition' && name === 'LAYER') {
        inputs[name] = args.layer ?? 'brightness';
      } else if ((command === 'video' || command === 'audio') && name === 'SOURCE_TYPE') {
        inputs[name] = Object.hasOwn(args, 'url') ? 'url' : 'asset';
      } else if ((command === 'video' || command === 'audio') && name === 'SOURCE') {
        inputs[name] = args.url ?? args.asset ?? '';
        delete extras.asset;
        delete extras.url;
      } else if ((command === 'videoControl' || command === 'audioControl') && name === 'VALUE') {
        const valueField = dsl4VideoControlValueFields[String(args.operation)];
        inputs[name] = valueField ? (args[valueField] ?? '') : '';
        if (valueField) delete extras[valueField];
      } else if (
        command === 'audioControl' &&
        name === 'VOLUME' &&
        !['playUntilDone', 'play', 'loop', 'resume'].includes(String(args.operation))
      ) {
        inputs[name] = '';
      } else if (name === 'TYPE')
        inputs[name] =
          command === 'setVariable' && typeof args.expression === 'string'
            ? 'expression'
            : typeof args.value;
      else if (
        command === 'setVariable' &&
        name === 'VALUE' &&
        typeof args.expression === 'string'
      ) {
        inputs[name] = args.expression;
        delete extras.expression;
      } else if (name === 'SPEC') {
        inputs[name] = json(value);
        for (const key of Object.keys(extras)) delete extras[key];
      } else if (
        command === 'choice' &&
        name === 'OPTIONS' &&
        Object.hasOwn(args, 'presentation')
      ) {
        inputs[name] = json({options: args.options, presentation: args.presentation});
        delete extras.presentation;
      } else if (command === 'pose' && name === 'STEPS' && Object.hasOwn(args, 'cycle')) {
        inputs[name] = json({cycle: args.cycle});
        delete extras.cycle;
      } else if (name === 'TEXT' && isDsl4TextInterpolation(args.text) && !multilineText) {
        inputs[name] = '';
      } else if (jsonInputs.has(name)) inputs[name] = json(args[field]);
      else if (
        command === 'setText' &&
        name === 'TEXT' &&
        (typeof args.text !== 'string' || (textSafeLiterals && /[\r\n]/u.test(args.text)))
      ) {
        inputs[name] = json(args.text);
        textFormat = 'json';
      } else inputs[name] = args[field] ?? '';
      delete extras[field];
    }
    const references = Object.entries(inputs).filter(
      ([, value]) => isRecord(value) && Object.hasOwn(value, 'ref'),
    );
    for (const [name] of references)
      inputs[name] = spec.arguments.find((argument) => argument.name === name)?.defaultValue ?? '';
    const id = add(`${runtimePrefix}${blockCommand}`, inputs);
    if (Object.hasOwn(inputs, 'TEXT') && isDsl4TextInterpolation(args.text) && !multilineText) {
      // Formatting nodes need typed values, which only source validation has; it ran before this.
      if (!dsl4TextInterpolationFormats(args.text))
        evaluateDsl4TextInterpolation(
          args.text,
          () => '',
          () => '',
        );
      attachText(id, 'TEXT', args.text.interpolate as Dsl4TextExpression);
    }
    for (const [name, reference] of references) attachNode(id, name, reference);
    for (const argument of spec.arguments) {
      if (!argument.menu || inputs[argument.name] === '') continue;
      const {opcode, field} = menuIdentity(form, argument.menu);
      const menuId = add(opcode);
      blocks[menuId]!.shadow = true;
      blocks[menuId]!.parent = id;
      blocks[menuId]!.fields = {[field]: [String(inputs[argument.name]), null]};
      blocks[id]!.inputs[argument.name] = [1, menuId];
    }
    if (!Object.keys(extras).length && textFormat === 'plain') return id;
    const wrapper = add(`${prefix}actionOptions`, {
      PROPERTIES: json({arguments: extras, textFormat}),
    });
    connect(wrapper, id, true);
    return wrapper;
  }
  /** The value a number or boolean reporter reads: a literal, or a variable or constant reporter. */
  function attachTextValue(parent: string, name: string, value: Dsl4TextValue) {
    if (typeof value !== 'object') {
      blocks[parent]!.inputs[name] = [1, [typeof value === 'number' ? 4 : 10, String(value)]];
      return;
    }
    const child =
      'variable' in value
        ? add(`${prefix}narrativeVariable`, {NAME: value.variable})
        : add(`${prefix}narrativeConstant`, {NAME: value.constant});
    blocks[child]!.parent = parent;
    blocks[parent]!.inputs[name] = [3, child, [10, '']];
  }
  function attachText(parent: string, name: string, expression: Dsl4TextExpression) {
    if (typeof expression !== 'object') {
      blocks[parent]!.inputs[name] = [
        1,
        [typeof expression === 'number' ? 4 : 10, String(expression)],
      ];
      return;
    }
    // Blank DIGITS and GROUPING keep an omitted setting omitted, so the source reads back the same.
    const child =
      'number' in expression
        ? add(`${prefix}narrativeNumber`, {
            DIGITS: expression.fractionDigits === undefined ? '' : expression.fractionDigits,
            GROUPING: expression.grouping === undefined ? '' : String(expression.grouping),
          })
        : 'boolean' in expression
          ? add(`${prefix}narrativeBoolean`, {TRUE: expression.true, FALSE: expression.false})
          : 'variable' in expression
            ? add(`${prefix}narrativeVariable`, {NAME: expression.variable})
            : 'constant' in expression
              ? add(`${prefix}narrativeConstant`, {NAME: expression.constant})
              : add('operator_join');
    blocks[child]!.parent = parent;
    blocks[parent]!.inputs[name] = [3, child, [10, '']];
    if ('number' in expression) attachTextValue(child, 'VALUE', expression.number);
    if ('boolean' in expression) attachTextValue(child, 'VALUE', expression.boolean);
    if ('join' in expression) {
      attachText(child, 'STRING1', expression.join[0]);
      attachText(child, 'STRING2', expression.join[1]);
    }
  }

  function attachNode(parent: string, name: string, value: unknown) {
    if (!isRecord(value)) return;
    let child: string;
    if (Object.keys(value).length === 1 && typeof value.ref === 'string') {
      const [scope, column] = value.ref.split('.');
      child = add(`${prefix}narrativeReference`, {SCOPE: scope, COLUMN: column});
    } else if (typeof value.variable === 'string')
      child = add(`${prefix}narrativeVariable`, {NAME: value.variable});
    else if (Object.keys(value).length === 1 && typeof value.constant === 'string')
      child = add(`${prefix}narrativeConstant`, {NAME: value.constant});
    else if (isRecord(value.compare)) {
      child = add(`${prefix}narrativeCompare`, {
        LEFT: json(value.compare.left),
        OP: value.compare.operator,
        RIGHT: json(value.compare.right),
      });
      attachNode(child, 'LEFT', value.compare.left);
      attachNode(child, 'RIGHT', value.compare.right);
    } else if (Object.hasOwn(value, 'not')) {
      child = add(`${prefix}narrativeNot`, {VALUE: json(value.not)});
      attachNode(child, 'VALUE', value.not);
    } else {
      const kind = Object.hasOwn(value, 'all') ? 'all' : 'any';
      const nodes = value[kind];
      if (!Array.isArray(nodes) || nodes.length < 2) return;
      if (nodes.length > 2) {
        child = add(`${prefix}narrativeLogicList`, {
          OP: kind === 'all' ? 'and' : 'or',
          VALUES: json(nodes),
        });
        blocks[child]!.parent = parent;
        blocks[parent]!.inputs[name] = [2, child];
        return;
      }
      const left = nodes.length === 2 ? nodes[0] : {[kind]: nodes.slice(0, -1)};
      const right = nodes.at(-1);
      child = add(`${prefix}narrativeLogic`, {
        LEFT: json(left),
        OP: kind === 'all' ? 'and' : 'or',
        RIGHT: json(right),
      });
      attachNode(child, 'LEFT', left);
      attachNode(child, 'RIGHT', right);
    }
    blocks[child]!.parent = parent;
    blocks[parent]!.inputs[name] = [2, child];
  }
  blocks[hatId] = {
    opcode: dsl4LabeledBlockSourceHatOpcode,
    next: null,
    parent: null,
    inputs: {VERSION: [1, [10, String(version)]], LABEL: [1, [10, label]]},
    fields: {},
    shadow: false,
    topLevel: true,
    x: 40,
    y: 40,
  };
  let previous = hatId;
  let configPrevious: string | undefined;
  const belongsToSettings = (key: string) =>
    dsl4ConfigDefinitionKeys.has(key) && (actorsInSettings || key !== 'actors');
  if (Object.keys(source).some(belongsToSettings)) {
    configPrevious = add(dsl4ConfigBlockSourceHatOpcode, {LABEL: label});
    Object.assign(blocks[configPrevious]!, {topLevel: true, x: 940, y: 40});
  }
  function appendDeclaration(id: string, key: string) {
    if (configPrevious && belongsToSettings(key)) {
      connect(configPrevious, id);
      configPrevious = id;
    } else {
      connect(previous, id);
      previous = id;
    }
  }
  for (const includeEntry of includeLabels) {
    if (typeof includeEntry === 'string') {
      const id = add(dsl4IncludeBlocksOpcode, {LABEL: includeEntry});
      connect(previous, id);
      previous = id;
      continue;
    }
    if (version !== '4.0' || !includeEntry.paths.length)
      fail('An include section requires a 4.0 declaration and at least one document');
    const section = add(`${prefix}useSection`);
    blocks[section]!.fields = {ENABLED: [dsl4SectionMenuValue(includeEntry.condition), null]};
    connect(previous, section);
    previous = section;
    let previousInclude = section;
    for (const label of includeEntry.paths) {
      const id = add(dsl4IncludeBlocksOpcode, {LABEL: label});
      connect(previousInclude, id, previousInclude === section);
      previousInclude = id;
    }
  }
  // Actors close the settings chain, so YAML read back keeps the order it had when they stood at the
  // head of the story chain.
  const definitions = Object.entries(source);
  if (actorsInSettings)
    definitions.sort(([left], [right]) => Number(left === 'actors') - Number(right === 'actors'));
  for (const [key, value] of definitions) {
    if (key === 'scenes' || key === 'kamishibai' || key === 'actions') continue;
    if (key === 'include' || key === 'invalidate')
      fail('Includes must be represented by includeBlocks');
    if (key === 'localization' && isRecord(value) && isRecord(value.tracks)) {
      const settings = add(`${prefix}localizationSettings`, {DEFAULT: value.default});
      appendDeclaration(settings, key);
      let previousTrack = settings;
      for (const [locale, document] of Object.entries(value.tracks)) {
        const track = add(`${prefix}localizationTrack`, {LOCALE: locale, DOCUMENT: document});
        connect(previousTrack, track, previousTrack === settings);
        previousTrack = track;
      }
      continue;
    }
    if (key === 'lines' && isRecord(value) && Object.keys(value).length) {
      for (const [name, lines] of Object.entries(value)) {
        if (!isRecord(lines)) fail('Localized scene lines must be a mapping');
        const scene = add(`${prefix}localizedSceneLines`);
        blocks[scene]!.fields = {SCENE: [name, null]};
        appendDeclaration(scene, key);
        let previousLine = scene;
        for (const [lineId, line] of Object.entries(lines)) {
          if (!isRecord(line)) fail('Localized line must be a mapping');
          const subtitle = line.subtitle;
          const lineBlock = add(`${prefix}localizedLine`, {
            SUBTITLE: typeof subtitle === 'string' ? encodeLocalizedBlockText(subtitle) : '',
          });
          blocks[lineBlock]!.fields = {
            LINE: [lineId, null],
            MODE: [subtitle === null ? 'off' : 'text', null],
            VOICE: [line.voiceAsset ?? dsl4LocalizedNoVoice, null],
          };
          connect(previousLine, lineBlock, previousLine === scene);
          previousLine = lineBlock;
        }
      }
      continue;
    }
    if (key === 'labels' && isRecord(value) && Object.keys(value).length) {
      for (const [name, labels] of Object.entries(value)) {
        if (!isRecord(labels)) fail('Localized scene labels must be a mapping');
        const scene = add(`${prefix}localizedSceneLabels`);
        blocks[scene]!.fields = {SCENE: [name, null]};
        appendDeclaration(scene, key);
        let previousLabel = scene;
        for (const [labelId, text] of Object.entries(labels)) {
          if (typeof text !== 'string') fail('Localized label text must be a string');
          const labelBlock = add(`${prefix}localizedLabel`, {TEXT: encodeLocalizedBlockText(text)});
          blocks[labelBlock]!.fields = {LABEL: [labelId, null]};
          connect(previousLabel, labelBlock, previousLabel === scene);
          previousLabel = labelBlock;
        }
      }
      continue;
    }
    const definition = definitionSpecs.find((spec) => spec.path[0] === key);
    if (definition) {
      if (definition.defaultName === undefined) {
        const id = add(`${prefix}${definition.opcode}`, {VALUE: json(value)});
        appendDeclaration(id, key);
        continue;
      }
      const collection = definition.path.length === 2 && isRecord(value) ? value.keymaps : value;
      if (!isRecord(collection)) fail(`Invalid ${key} definition mapping`);
      if (Object.keys(collection).length) {
        for (const [name, child] of Object.entries(collection)) {
          const id = add(`${prefix}${definition.opcode}`, {NAME: name, VALUE: json(child)});
          appendDeclaration(id, key);
        }
        continue;
      }
      // Empty mappings have no named definitions; preserve their explicit presence below.
    }
    const entries: [string[], unknown][] =
      isRecord(value) && Object.keys(value).length
        ? Object.entries(value).map(([name, child]) => [[key, name], child])
        : [[[key], value]];
    for (const [path, child] of entries) {
      const id = add(`${prefix}property`, {PATH: json(path), VALUE: json(child)});
      appendDeclaration(id, key);
    }
  }
  if (source.actions !== undefined) {
    if (!Array.isArray(source.actions)) fail('An action fragment must contain actions');
    const fragmentId = add(`${prefix}actionFragment`);
    connect(previous, fragmentId);
    previous = fragmentId;
    let previousAction = fragmentId;
    for (const sourceAction of source.actions) {
      if (!isRecord(sourceAction)) fail('Source action must be a mapping');
      const actionId = action(sourceAction);
      connect(previousAction, actionId, previousAction === fragmentId);
      previousAction = actionId;
    }
  }
  if (source.scenes !== undefined && !isRecord(source.scenes))
    fail('Source scenes must be a mapping');
  for (const [name, sourceScene] of Object.entries(source.scenes ?? {})) {
    const properties = isRecord(sourceScene) ? {...sourceScene} : {};
    delete properties.actions;
    const sceneId = add(`${prefix}scene`, {SCENE: name, PROPERTIES: json(properties)});
    connect(previous, sceneId);
    previous = sceneId;
    const actions = Array.isArray(sourceScene)
      ? sourceScene
      : (sourceScene as Record<string, unknown>).actions;
    if (!Array.isArray(actions)) fail(`Scene ${name} must contain actions`);
    let previousAction = sceneId;
    for (const sourceAction of actions) {
      if (!isRecord(sourceAction)) fail('Source action must be a mapping');
      const actionId = action(sourceAction);
      connect(previousAction, actionId, previousAction === sceneId);
      previousAction = actionId;
    }
  }
  // Declarations are built under their canonical names; give them the base project's spelling.
  if (declarations === 'unified') formDsl4AuthoringBlocks(blocks, form);
  return blocks;
}

/** Read connected blocks only; there is no original YAML or original action cache to fall back to. */
export function readDsl4StructuredBlockSource(
  savedBlocks: Record<string, unknown>,
  hatId: string,
  readInput: (input: unknown) => unknown,
  {
    entry = true,
    resolveInclude,
    onSourceLocation,
    configHatIds = entry
      ? Object.keys(savedBlocks)
          .filter(
            (id) => isRecord(savedBlocks[id]) && isDsl4ConfigBlockSourceHat(savedBlocks[id].opcode),
          )
          .sort((left, right) => {
            const label = (id: string) =>
              String(readInput((savedBlocks[id] as Block).inputs.LABEL ?? [1, [10, '']]));
            return label(left) < label(right) ? -1 : label(left) > label(right) ? 1 : 0;
          })
      : [],
  }: {
    entry?: boolean;
    resolveInclude?: (blockId: string) => string;
    onSourceLocation?: (path: readonly (string | number)[], blockId: string) => void;
    configHatIds?: readonly string[];
  } = {},
): string {
  // A project saved before the palettes were unified spells its declarations with the retired
  // extension; read every spelling as one.
  const blocks = canonicalizeDsl4AuthoringBlocks(savedBlocks);
  const visited = new Set<string>([hatId]);
  const locations = new WeakMap<object, string>();
  function located<T extends object>(value: T, blockId: string): T {
    locations.set(value, blockId);
    return value;
  }
  const source: Record<string, unknown> = {};
  const scenes: Record<string, unknown> = {};
  const paths: string[][] = [];
  let hasIncludeBlocks = false;
  const includeEntries: {entry: Dsl4IncludeEntry; blockId: string; childIds: string[]}[] = [];
  let hasSections = false;
  const activeBlockIds = new Set<string>([hatId]);
  if (isDsl4LabeledBlockSourceHat((blocks[hatId] as Block).opcode) && entry) {
    source.kamishibai = String(readInput((blocks[hatId] as Block).inputs.VERSION));
    paths.push(['kamishibai']);
    onSourceLocation?.(['kamishibai'], hatId);
  }
  const ids = new Map(Object.entries(blocks).map(([id, block]) => [block, id]));
  function assignProperty(path: readonly string[], value: unknown, blockId: string) {
    if (
      paths.some((previous) =>
        previous
          .slice(0, Math.min(path.length, previous.length))
          .every((key, index) => key === path[index]),
      )
    )
      throw new Dsl4BlockSourceError(
        'K4-BLOCK-SOURCE-GRAPH-001',
        'Duplicate or overlapping story property',
        // The screen names the correction by this cause; the code stays the public one.
        {blockId, cause: {code: 'K4-SETTINGS-DUPLICATE-001'}},
      );
    paths.push([...path]);
    let container = source;
    for (const key of path.slice(0, -1)) {
      const child = (container[key] ??= {});
      if (!isRecord(child)) fail('Conflicting story property', blockId);
      container = child;
    }
    container[path[path.length - 1]!] = value;
    // Record definitions by path, including scalar values that cannot be WeakMap keys.
    onSourceLocation?.(path, blockId);
  }
  /** ANCHOR, or STABLEID in a project saved before the input was renamed. */
  function anchorInput(block: Block): string {
    const current = Object.hasOwn(block.inputs, 'ANCHOR') ? String(input(block, 'ANCHOR')) : '';
    const legacy = Object.hasOwn(block.inputs, 'STABLEID') ? String(input(block, 'STABLEID')) : '';
    if (current && legacy)
      fail('Set the anchor in ANCHOR only; STABLEID is its old name', ids.get(block));
    if (!Object.hasOwn(block.inputs, 'ANCHOR') && !Object.hasOwn(block.inputs, 'STABLEID'))
      input(block, 'ANCHOR');
    return current || legacy;
  }
  function input(block: Block, name: string): unknown {
    if (!Object.hasOwn(block.inputs, name))
      fail(`Missing source block input ${name}`, ids.get(block));
    const connection = block.inputs[name];
    const candidateId = Array.isArray(connection) ? connection[1] : undefined;
    const candidate = typeof candidateId === 'string' ? blocks[candidateId] : undefined;
    if (isRecord(candidate)) {
      if (
        typeof candidate.opcode === 'string' &&
        candidate.opcode.startsWith(`${prefix}narrative`)
      ) {
        const reporter = readBlock(String(candidateId), ids.get(block)!);
        if (reporter.next !== null)
          fail('Narrative reporters cannot contain a next block', String(candidateId));
        const opcode = reporter.opcode.slice(prefix.length);
        if (opcode === 'narrativeReference')
          return located(
            {ref: `${String(input(reporter, 'SCOPE'))}.${String(input(reporter, 'COLUMN'))}`},
            String(candidateId),
          );
        if (opcode === 'narrativeVariable') return {variable: String(input(reporter, 'NAME'))};
        if (opcode === 'narrativeConstant') return {constant: String(input(reporter, 'NAME'))};
        if (opcode === 'narrativeCompare')
          return {
            compare: {
              left: nodeInput(reporter, 'LEFT'),
              operator: String(input(reporter, 'OP')),
              right: nodeInput(reporter, 'RIGHT'),
            },
          };
        if (opcode === 'narrativeLogic') {
          const operator = input(reporter, 'OP');
          if (operator !== 'and' && operator !== 'or')
            fail('Unknown narrative logic operator', String(candidateId));
          return {
            [operator === 'and' ? 'all' : 'any']: [
              nodeInput(reporter, 'LEFT'),
              nodeInput(reporter, 'RIGHT'),
            ],
          };
        }
        if (opcode === 'narrativeNot') return {not: nodeInput(reporter, 'VALUE')};
        if (opcode === 'narrativeLogicList') {
          const operator = input(reporter, 'OP');
          if (operator !== 'and' && operator !== 'or')
            fail('Unknown narrative logic operator', String(candidateId));
          return {[operator === 'and' ? 'all' : 'any']: nodeInput(reporter, 'VALUES')};
        }
        fail('Only narrative value reporters may connect to an input', String(candidateId));
      }
      const menu =
        dsl4TurboWarpActionBlockSpecs
          .flatMap((spec) => spec.arguments)
          .filter((arg) => arg.name === name && arg.menu)
          .flatMap((arg) =>
            (['runtime', 'bundle'] as const).map((form) => menuIdentity(form, arg.menu!)),
          )
          .find(({opcode}) => opcode === candidate.opcode) ??
        (name === 'ENABLED' && candidate.opcode === `${prefix}menu_sectionEnabled`
          ? {opcode: candidate.opcode, field: 'sectionEnabled'}
          : undefined);
      if (menu) {
        const fields = isRecord(candidate.fields) ? candidate.fields : {};
        const field = fields[menu.field];
        if (
          visited.has(candidateId) ||
          candidate.shadow !== true ||
          candidate.next !== null ||
          candidate.parent !== ids.get(block) ||
          !isRecord(candidate.inputs) ||
          Object.keys(candidate.inputs).length ||
          !Array.isArray(field)
        ) {
          fail('Invalid source menu shadow', candidateId);
        }
        visited.add(candidateId);
        return literalInput([1, [10, field[0]]], block);
      }
      if (
        visited.has(candidateId) ||
        candidate.shadow !== true ||
        candidate.parent !== ids.get(block)
      ) {
        fail('Invalid or shared source input shadow', candidateId);
      }
      visited.add(candidateId);
    }
    return literalInput(connection, block);
  }
  function textReporterInput(owner: Block): unknown {
    const raw = owner.inputs.TEXT;
    const ownerId = ids.get(owner)!;
    if (!Array.isArray(raw)) fail('Missing text input', ownerId);
    let nodes = 0;
    function readLiteral(literal: unknown, blockId: string, stringOnly = false): string | number {
      if (Array.isArray(literal) && literal.length === 2) {
        const [type, value] = literal;
        if (
          type === 10 &&
          typeof value === 'string' &&
          value.length <= dsl4TextInterpolationLimits.chars
        )
          return value;
        if (
          !stringOnly &&
          [4, 5, 6, 7, 8].includes(type) &&
          (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
          Number.isFinite(Number(value))
        )
          return Number(value);
      }
      return fail('Text interpolation requires a string or finite number literal', blockId);
    }
    function staticLiteral(value: unknown, parent: string, stringOnly = false): string | number {
      if (typeof value !== 'string') return readLiteral(value, parent, stringOnly);
      const block = blocks[value];
      if (
        !isRecord(block) ||
        visited.has(value) ||
        block.shadow !== true ||
        block.topLevel !== false ||
        block.parent !== parent ||
        block.next !== null ||
        !isRecord(block.inputs) ||
        Object.keys(block.inputs).length !== 0 ||
        !isRecord(block.fields)
      )
        fail('Invalid or shared text interpolation shadow', value);
      visited.add(value);
      const text = block.opcode === 'text';
      const numeric =
        typeof block.opcode === 'string' &&
        /^math_(?:number|integer|whole_number|positive_number|angle)$/u.test(block.opcode);
      const field = text ? block.fields.TEXT : numeric ? block.fields.NUM : undefined;
      return readLiteral(
        [text ? 10 : 4, Array.isArray(field) ? field[0] : undefined],
        value,
        stringOnly,
      );
    }
    function read(parent: Block, socket: string, depth: number): Dsl4TextExpression {
      const blockId = ids.get(parent)!;
      if (depth > dsl4TextInterpolationLimits.depth || ++nodes > dsl4TextInterpolationLimits.nodes)
        fail('Text interpolation exceeds its nesting or size limit', blockId);
      const tuple = parent.inputs[socket];
      if (!Array.isArray(tuple)) fail('Missing text interpolation input', blockId);
      if (tuple[0] === 1 && tuple.length === 2) return staticLiteral(tuple[1], blockId);
      const candidate = tuple[1];
      if (
        typeof candidate !== 'string' ||
        !((tuple[0] === 2 && tuple.length === 2) || (tuple[0] === 3 && tuple.length === 3))
      )
        fail('Invalid text interpolation connection', blockId);
      if (tuple[0] === 3 && tuple[2] !== null) staticLiteral(tuple[2], blockId);
      const node = readBlock(candidate, blockId);
      if (node.next !== null) fail('Text reporters cannot contain a next block', candidate);
      if (
        node.opcode === 'operator_join' &&
        Object.keys(node.inputs).length === 2 &&
        Object.hasOwn(node.inputs, 'STRING1') &&
        Object.hasOwn(node.inputs, 'STRING2')
      ) {
        return {join: [read(node, 'STRING1', depth + 1), read(node, 'STRING2', depth + 1)]};
      }
      if (
        node.opcode === `${prefix}narrativeVariable` ||
        node.opcode === `${prefix}narrativeConstant`
      )
        return reporterName(node, candidate);
      if (node.opcode === `${prefix}narrativeNumber`) {
        const digits = setting(node, 'DIGITS', candidate);
        const grouping = setting(node, 'GROUPING', candidate);
        if (digits !== '' && !/^(?:[0-9]|1[0-9]|20)$/u.test(digits))
          fail('Decimals must be blank or a whole number from 0 to 20', candidate);
        if (!['', 'true', 'false'].includes(grouping))
          fail('Separators must be blank, true or false', candidate);
        return {
          number: readValue(node, 'number', candidate, depth),
          ...(digits === '' ? {} : {fractionDigits: Number(digits)}),
          ...(grouping === '' ? {} : {grouping: grouping === 'true'}),
        };
      }
      if (node.opcode === `${prefix}narrativeBoolean`)
        return {
          boolean: readValue(node, 'boolean', candidate, depth),
          true: setting(node, 'TRUE', candidate),
          false: setting(node, 'FALSE', candidate),
        };
      return fail(
        'Only operator_join and the story variable, constant, number and true/false reporters may connect to story text',
        candidate,
      );
    }
    function reporterName(node: Block, blockId: string): {variable: string} | {constant: string} {
      const name = node.inputs.NAME;
      const constant = node.opcode === `${prefix}narrativeConstant`;
      if (!Array.isArray(name) || name.length !== 2 || name[0] !== 1)
        fail(`The story ${constant ? 'constant' : 'variable'} name must be a literal`, blockId);
      const value = String(staticLiteral(name[1], blockId, true));
      return constant ? {constant: value} : {variable: value};
    }
    /** A literal text setting of a number or true/false reporter. */
    function setting(node: Block, socket: string, blockId: string) {
      const tuple = node.inputs[socket];
      if (!Array.isArray(tuple) || tuple.length !== 2 || tuple[0] !== 1)
        fail(`The ${socket} setting must be a literal`, blockId);
      return String(staticLiteral(tuple[1], blockId));
    }
    /** The value a number or true/false reporter formats: a literal of its kind, or a variable or constant. */
    function readValue(
      node: Block,
      kind: 'number' | 'boolean',
      blockId: string,
      depth: number,
    ): Dsl4TextValue {
      if (
        depth + 1 > dsl4TextInterpolationLimits.depth ||
        ++nodes > dsl4TextInterpolationLimits.nodes
      )
        fail('Text interpolation exceeds its nesting or size limit', blockId);
      const tuple = node.inputs.VALUE;
      if (!Array.isArray(tuple)) fail('Missing value input', blockId);
      if (tuple[0] === 1 && tuple.length === 2) {
        const literal = staticLiteral(tuple[1], blockId);
        if (kind === 'boolean') {
          if (literal !== 'true' && literal !== 'false')
            fail(
              'A true/false reporter needs true, false, a story variable or a constant',
              blockId,
            );
          return literal === 'true';
        }
        const number = typeof literal === 'number' ? literal : Number(literal);
        if (typeof literal === 'string' && literal.trim() === '')
          fail('A number is required', blockId);
        if (!Number.isFinite(number)) fail('A number is required', blockId);
        return number;
      }
      const candidate = tuple[1];
      if (
        typeof candidate !== 'string' ||
        !((tuple[0] === 2 && tuple.length === 2) || (tuple[0] === 3 && tuple.length === 3))
      )
        fail('Invalid value connection', blockId);
      if (tuple[0] === 3 && tuple[2] !== null) staticLiteral(tuple[2], blockId);
      const reporter = readBlock(candidate, blockId);
      if (reporter.next !== null) fail('Value reporters cannot contain a next block', candidate);
      if (
        reporter.opcode !== `${prefix}narrativeVariable` &&
        reporter.opcode !== `${prefix}narrativeConstant`
      )
        fail('Only a story variable or constant may connect to a formatted value', candidate);
      return reporterName(reporter, candidate);
    }
    if (raw[0] === 1 && raw.length === 2) {
      const shadow = raw[1];
      const shadowBlock = typeof shadow === 'string' ? blocks[shadow] : undefined;
      const fixedString =
        (Array.isArray(shadow) &&
          shadow.length === 2 &&
          shadow[0] === 10 &&
          typeof shadow[1] === 'string') ||
        (isRecord(shadowBlock) && shadowBlock.opcode === 'text');
      return fixedString ? input(owner, 'TEXT') : staticLiteral(shadow, ownerId);
    }
    if (typeof raw[1] !== 'string')
      fail('Only literal or allowed reporter inputs are supported for story text', ownerId);
    const expression = {interpolate: read(owner, 'TEXT', 0)};
    try {
      // readValue has already checked each formatted value's shape against its block.
      if (!dsl4TextInterpolationFormats(expression))
        evaluateDsl4TextInterpolation(
          expression,
          () => '',
          () => '',
        );
    } catch (error) {
      fail((error as Error).message, ids.get(owner));
    }
    return expression;
  }

  function literalInput(connection: unknown, block: Block): unknown {
    try {
      return readInput(connection);
    } catch (error) {
      if (error instanceof Dsl4BlockSourceError && error.blockId === null) {
        throw new Dsl4BlockSourceError(error.code, error.message, {
          blockId: ids.get(block)!,
          cause: error,
        });
      }
      throw error;
    }
  }
  function recordJson(block: Block, name: string): Record<string, unknown> {
    const value = parseJson(input(block, name));
    if (!isRecord(value)) fail(`${name} must contain a JSON object`);
    return value;
  }
  function nodeInput(block: Block, name: string): unknown {
    const value = input(block, name);
    return isRecord(value) ? value : parseJson(value, ids.get(block));
  }
  function substack(block: Block, name = 'SUBSTACK'): string | null {
    const value = block.inputs[name];
    if (value === undefined) return null;
    if (!Array.isArray(value) || value[0] !== 2 || typeof value[1] !== 'string')
      fail('Invalid scene/action substack');
    return value[1];
  }
  function readBlock(id: string, parent: string): Block {
    if (visited.has(id)) fail('Source block graph contains a cycle or shared block', id);
    visited.add(id);
    const block = blocks[id];
    if (
      !isRecord(block) ||
      typeof block.opcode !== 'string' ||
      !isRecord(block.inputs) ||
      block.parent !== parent ||
      block.topLevel !== false ||
      block.shadow !== false ||
      (block.next !== null && typeof block.next !== 'string')
    ) {
      fail('Source block is missing or has invalid connections', id);
    }
    const helperInputs: Record<string, string[]> = {
      [`${prefix}property`]: ['PATH', 'VALUE'],
      [`${prefix}scene`]: ['SCENE', 'PROPERTIES', 'SUBSTACK'],
      [`${prefix}actionOptions`]: ['PROPERTIES', 'SUBSTACK'],
      [`${prefix}useSection`]: ['SUBSTACK'],
      [`${prefix}poseSteps`]: ['TARGET', 'SUBSTACK'],
      [`${prefix}poseStep`]: ['POSE', 'SKIN', 'SOUND'],
      [`${prefix}localizationSettings`]: ['DEFAULT', 'SUBSTACK'],
      [`${prefix}localizationTrack`]: ['LOCALE', 'DOCUMENT'],
      [`${prefix}localizedSceneLines`]: ['SCENE', 'SUBSTACK'],
      [`${prefix}localizedLine`]: ['LINE', 'SUBTITLE', 'MODE', 'VOICE'],
      [`${prefix}sayLine`]: ['TARGET', 'LINE', 'WAIT', 'OPTIONS'],
      [`${prefix}localizedSceneLabels`]: ['SCENE', 'SUBSTACK'],
      [`${prefix}localizedLabel`]: ['LABEL', 'TEXT'],
      // STABLEID is the input's name in projects saved before it was renamed to ANCHOR.
      [`${prefix}setTextLabel`]: ['TARGET', 'LABEL', 'STYLE', 'ANCHOR', 'STABLEID'],
      [`${prefix}customAction`]: ['TARGET', 'COMMAND', 'ARGUMENTS', 'ANCHOR', 'STABLEID'],
      [`${prefix}includeMacro`]: ['MACRO', 'ARGS'],
      [`${prefix}includeActions`]: ['LABEL'],
      [`${prefix}actionFragment`]: ['SUBSTACK'],
      [dsl4IncludeBlocksOpcode]: ['LABEL'],
      ...Object.fromEntries(
        Object.entries(dsl4NarrativeBlockInputs).map(([name, inputs]) => [
          `${prefix}${name}`,
          [...inputs],
        ]),
      ),
    };
    const definition = definitionByOpcode.get(block.opcode);
    const expected = definition
      ? definition.defaultName === undefined
        ? ['VALUE']
        : ['NAME', 'VALUE']
      : helperInputs[block.opcode];
    if (expected && Object.keys(block.inputs).some((name) => !expected.includes(name))) {
      fail('Unexpected input in source declaration', id);
    }
    return block as Block;
  }
  function action(block: Block, blockId: string): Record<string, unknown> {
    if (block.opcode === `${prefix}actionOptions`) {
      const options = recordJson(block, 'PROPERTIES');
      if (
        Object.keys(options).some((key) => !['arguments', 'textFormat'].includes(key)) ||
        !isRecord(options.arguments) ||
        !['plain', 'json'].includes(String(options.textFormat ?? 'plain'))
      ) {
        fail('Invalid action options');
      }
      const childId = substack(block);
      if (!childId) fail('Action options must contain exactly one action');
      const child = readBlock(childId, blockId);
      if (child.next !== null || isDsl4StructuredSourceOpcode(child.opcode))
        fail('Action options must contain exactly one core action');
      return coreAction(child, options.arguments, options.textFormat === 'json');
    }
    if (block.opcode === `${prefix}poseSteps`) {
      const steps: PoseStep[] = [];
      let parent = blockId;
      let stepId = substack(block);
      while (stepId !== null) {
        const step = readBlock(stepId, parent);
        if (step.opcode !== `${prefix}poseStep`)
          fail('Pose steps may contain only pose step blocks', stepId);
        const skin = String(input(step, 'SKIN'));
        const sound = String(input(step, 'SOUND'));
        steps.push({
          pose: String(input(step, 'POSE')),
          ...(skin.trim() === '' ? {} : {skin}),
          ...(sound.trim() === '' ? {} : {sound}),
        });
        parent = stepId;
        stepId = step.next;
      }
      if (!steps.length) fail('Pose steps must contain at least one pose step', blockId);
      return {[`${String(input(block, 'TARGET'))}.pose`]: {steps}};
    }
    if (block.opcode === `${prefix}poseStep`)
      fail('Pose step blocks must be placed inside recognize actor pose steps', blockId);
    if (block.opcode === `${prefix}sayLine`) {
      const options = recordJson(block, 'OPTIONS');
      if (['lineId', 'waitFor', 'text'].some((field) => Object.hasOwn(options, field)))
        fail('Use the dedicated inputs for line ID and wait mode', blockId);
      const wait = String(input(block, 'WAIT'));
      return {
        [`${String(input(block, 'TARGET'))}.say`]: {
          lineId: String(input(block, 'LINE')),
          ...(wait ? {waitFor: wait} : {}),
          ...options,
        },
      };
    }
    if (block.opcode === `${prefix}setTextLabel`) {
      const anchor = anchorInput(block);
      return {
        [`${String(input(block, 'TARGET'))}.setText`]: {
          labelId: String(input(block, 'LABEL')),
          style: input(block, 'STYLE'),
          ...(anchor ? {anchor} : {}),
        },
      };
    }
    if (block.opcode === `${prefix}customAction`) {
      const command = String(input(block, 'COMMAND'));
      if (
        isDsl4ReservedCustomActionName(command) ||
        (specs.has(command) && coreActionCommandForBlock(command) !== command)
      )
        fail('Core actions must use their own runtime blocks');
      const args = recordJson(block, 'ARGUMENTS');
      const anchor = anchorInput(block);
      return {
        [`${String(input(block, 'TARGET'))}.${command}`]: {
          arguments: args,
          ...(anchor ? {anchor} : {}),
        },
      };
    }
    return coreAction(block, {}, false);
  }
  function coreAction(
    block: Block,
    extras: Record<string, unknown>,
    jsonText: boolean,
  ): Record<string, unknown> {
    const blockCommand = [...specs.keys()].find(
      (name) =>
        block.opcode === name ||
        block.opcode === `${dsl4RuntimeOpcodePrefix('runtime')}${name}` ||
        block.opcode === `${dsl4RuntimeOpcodePrefix('bundle')}${name}`,
    );
    const spec = blockCommand ? specs.get(blockCommand) : undefined;
    if (!blockCommand || !spec)
      fail(`Unsupported source action opcode: ${block.opcode}`, ids.get(block));
    const command = coreActionCommandForBlock(blockCommand);
    if (
      Object.keys(block.inputs).some(
        (name) => !spec.arguments.some((argument) => argument.name === name),
      )
    ) {
      fail('Unexpected input in source action');
    }
    const args = Object.fromEntries(
      spec.arguments.map(({name}) => [
        name,
        (((command === 'audio' || command === 'audioControl') &&
          ['FADEIN', 'VOLUME', 'FADEOUT'].includes(name)) ||
          (command === 'transition' && ['LAYER', 'HOLD'].includes(name))) &&
        !Object.hasOwn(block.inputs, name)
          ? ''
          : name === 'TEXT' && ['say', 'think', 'setText'].includes(command)
            ? textReporterInput(block)
            : input(block, name),
      ]),
    );
    const textInterpolation = isDsl4TextInterpolation(args.TEXT) ? args.TEXT : undefined;
    if (textInterpolation) args.TEXT = '';
    let value: unknown;
    const references = Object.fromEntries(
      Object.entries(args).filter(
        ([, value]) =>
          isRecord(value) && Object.keys(value).length === 1 && Object.hasOwn(value, 'ref'),
      ),
    );
    for (const name of Object.keys(references))
      args[name] = spec.arguments.find((argument) => argument.name === name)?.defaultValue ?? '';
    try {
      value = sourceValueForDsl4CoreActionBlock(blockCommand, args);
    } catch (cause) {
      throw new Dsl4BlockSourceError(
        'K4-BLOCK-SOURCE-FRAGMENT-001',
        `Invalid ${command} block arguments`,
        {cause},
      );
    }
    for (const [name, reference] of Object.entries(references)) {
      const field = argumentFields[name];
      if (!field) fail('Reference is not supported in this core input', ids.get(block));
      if (isRecord(value)) value[field] = reference;
      else if (scalarFields[command] === field) value = reference;
      else fail('Reference is not supported in this core input', ids.get(block));
    }
    if (textInterpolation) {
      if (!isRecord(value) || jsonText)
        fail('Text reporter cannot be combined with JSON text encoding', ids.get(block));
      value.text = textInterpolation;
    }
    const optional = optionalInputs[command] ?? {};
    if (jsonText && !['say', 'think', 'setText'].includes(command))
      fail('JSON text encoding applies only to story text actions');
    if (isRecord(value)) {
      for (const [name, field] of Object.entries(optional)) {
        if (String(args[name]).trim() === '' && !Object.hasOwn(references, name))
          delete value[field];
      }
      if (jsonText) {
        const decoded = parseJson(args.TEXT);
        if (command !== 'setText' && !dsl4TextInterpolationFormats(decoded))
          fail('JSON speech text must contain formatted interpolation', ids.get(block));
        value.text = decoded;
      }
    } else if (jsonText) fail('JSON text encoding applies only to setText');
    const reserved = new Set(
      spec.arguments.map(({name}) => argumentFields[name]).filter((field) => field !== undefined),
    );
    if (command === 'video' || command === 'audio') {
      reserved.add('asset');
      reserved.add('url');
    }
    if (command === 'videoControl' || command === 'audioControl') {
      for (const field of Object.values(dsl4VideoControlValueFields)) reserved.add(field);
    }
    // Older audio blocks kept optional playback settings in actionOptions.
    if (command === 'audio' || command === 'audioControl') {
      for (const name of ['FADEIN', 'VOLUME', 'FADEOUT']) {
        if (String(args[name]).trim() === '') reserved.delete(argumentFields[name]!);
      }
    }
    if (spec.arguments.some(({name}) => name === 'SPEC') && Object.keys(extras).length)
      fail('SPEC already contains all action properties');
    if (Object.keys(extras).some((key) => reserved.has(key)))
      fail('Action options cannot override block inputs');
    if (Object.keys(extras).length) {
      const primary = scalarFields[command];
      value = {...extras, ...(isRecord(value) ? value : primary ? {[primary]: value} : {})};
    }
    const target =
      dsl4CoreActionManifest.find((entry) => entry.command === command)?.target === 'actor'
        ? `${String(args.TARGET)}.`
        : '';
    return {[`${target}${command}`]: value};
  }
  /** Reserve the include position in the source; `writeIncludes` fills it once all are read. */
  function startIncludes(id: string) {
    if (!resolveInclude) fail('includeBlocks requires a project label resolver', id);
    if (!hasIncludeBlocks) {
      if (Object.hasOwn(source, 'include') || Object.hasOwn(source, 'invalidate'))
        fail('Conflicting include declarations', id);
      source.include = [];
      paths.push(['include'], ['invalidate']);
      hasIncludeBlocks = true;
    }
  }
  /** Write the read entries as `include` and the top-level `invalidate`, in the reserved place. */
  function writeIncludes() {
    if (!hasIncludeBlocks) return;
    let written;
    try {
      written = writeDsl4IncludeEntries(includeEntries.map(({entry}) => entry));
    } catch (error) {
      if (!(error instanceof Dsl4IncludeEntriesError)) throw error;
      fail(error.message, includeEntries[0]?.blockId);
    }
    const ordered = Object.entries(source).flatMap(([key, value]): [string, unknown][] =>
      key === 'include'
        ? [
            ...(written.include ? [['include', written.include] as [string, unknown]] : []),
            ...(written.invalidate
              ? [['invalidate', written.invalidate] as [string, unknown]]
              : []),
          ]
        : [[key, value]],
    );
    for (const key of Object.keys(source)) delete source[key];
    Object.assign(source, Object.fromEntries(ordered));
    let plain = 0;
    let section = 0;
    for (const {entry, blockId, childIds} of includeEntries) {
      if (typeof entry === 'string') {
        onSourceLocation?.(['include', plain++], blockId);
        continue;
      }
      onSourceLocation?.(['invalidate', section], blockId);
      childIds.forEach((child, index) =>
        onSourceLocation?.(['invalidate', section, 'then', 'include', index], child),
      );
      section++;
    }
  }
  /** Whether a section's direct children start with includeBlocks; a mixed section is rejected. */
  function sectionHoldsIncludes(block: Block): boolean {
    const first = substack(block);
    return (
      first !== null && isDsl4IncludeBlocks(String((blocks[first] as Block | undefined)?.opcode))
    );
  }
  function sectionEnabled(block: Block, legacyState = true): boolean {
    if (legacyState) hasSections = true;
    const field = block.fields?.ENABLED;
    const enabled = Array.isArray(field) && field.length === 2 ? field[0] : undefined;
    if (enabled !== 'on' && enabled !== 'off')
      fail(
        typeof enabled === 'string' && enabled.startsWith(dsl4SectionConstantPrefix)
          ? 'A story constant can switch only actions and includes, not definitions'
          : 'Section mode must be a static on/off choice',
        ids.get(block),
      );
    return enabled === 'on';
  }
  /**
   * The condition of a section that the YAML keeps as `invalidate`: on, off, or a story constant
   * (`constant:<name>` in the menu). A constant section counts as active for the block view; its
   * value is known only once the story is composed.
   */
  function sectionCondition(block: Block): boolean | {constant: string} {
    const field = block.fields?.ENABLED;
    const value = Array.isArray(field) && field.length === 2 ? field[0] : undefined;
    if (typeof value === 'string' && value.startsWith(dsl4SectionConstantPrefix)) {
      const name = value.slice(dsl4SectionConstantPrefix.length);
      if (!/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(name) || forbiddenKeys.has(name))
        fail('Invalid story constant name in a section', ids.get(block));
      return {constant: name};
    }
    return sectionEnabled(block, false);
  }
  function actionChain(
    start: string | null,
    parent: string,
    enabled: boolean,
    depth = 0,
  ): Record<string, unknown>[] {
    if (depth > 32) fail('Section nesting exceeds its limit');
    const actions: Record<string, unknown>[] = [];
    let id = start;
    while (id !== null) {
      const block = readBlock(id, parent);
      if (enabled) activeBlockIds.add(id);
      if (block.opcode === `${prefix}useSection`) {
        const condition = sectionCondition(block);
        const value = {
          invalidate: {
            condition,
            then: actionChain(substack(block), id, enabled, depth + 1),
          },
        };
        if (enabled) actions.push(located(value, id));
      } else if (block.opcode === `${prefix}includeActions`) {
        if (!resolveInclude) fail('includeActions requires a project label resolver', id);
        const fragment = resolveInclude(id);
        if (enabled) actions.push(located({include: {actions: fragment}}, id));
      } else if (block.opcode === `${prefix}includeMacro`) {
        const macro = String(input(block, 'MACRO'));
        const source = String(input(block, 'ARGS'));
        // Blank and {} both mean no args; older blocks were saved blank.
        const args: unknown = source.trim() ? parseJson(source, id) : undefined;
        const empty = isRecord(args) && Object.keys(args).length === 0;
        if (enabled)
          actions.push(
            located({include: {macro, ...(args === undefined || empty ? {} : {args})}}, id),
          );
      } else if (
        ['narrativeIf', 'narrativeRepeat', 'narrativeForEach'].some(
          (name) => block.opcode === `${prefix}${name}`,
        )
      ) {
        if (String(readInput((blocks[hatId] as Block).inputs.VERSION)) !== '4.0')
          fail(
            'Narrative controls require a 4.0 declaration; replace the experimental 4.1 version and validate with --narrative-control',
            id,
          );
        let value: Record<string, unknown>;
        if (block.opcode === `${prefix}narrativeIf`)
          value = {
            if: {
              condition: nodeInput(block, 'CONDITION'),
              then: actionChain(substack(block), id, enabled, depth + 1),
              else: actionChain(substack(block, 'SUBSTACK2'), id, enabled, depth + 1),
            },
          };
        else {
          const body = actionChain(substack(block), id, enabled, depth + 1);
          const scope = String(input(block, 'AS'));
          if (
            block.opcode === `${prefix}narrativeRepeat` &&
            String(input(block, 'TIMES')).trim() === ''
          )
            fail('Repeat count must be a fixed integer', id);
          value =
            block.opcode === `${prefix}narrativeRepeat`
              ? {
                  repeat: {
                    times: Number(input(block, 'TIMES')),
                    ...(scope ? {as: scope} : {}),
                    do: body,
                  },
                }
              : {forEach: {as: scope, items: nodeInput(block, 'ITEMS'), do: body}};
        }
        if (enabled) actions.push(located(value, id));
      } else {
        const value = action(block, id);
        if (enabled) actions.push(located(value, id));
      }
      parent = id;
      id = block.next;
    }
    return actions;
  }
  function localizedField(block: Block, name: string) {
    const field = block.fields[name];
    if (Array.isArray(field) && typeof field[0] === 'string') return field[0];
    return String(input(block, name));
  }
  function readLocalizedBranch(
    block: Block,
    parent: string,
    opcode: string,
    keyInput: string,
    value: (child: Block, id: string) => unknown,
  ) {
    const entries: [string, unknown, string][] = [];
    const keys = new Set<string>();
    for (let id = substack(block); id !== null;) {
      const child = readBlock(id, parent);
      if (child.opcode !== `${prefix}${opcode}`) fail(`Expected ${opcode} block`, id);
      const key = localizedField(child, keyInput);
      if (!key || forbiddenKeys.has(key) || keys.has(key))
        fail('Duplicate or invalid localized key', id);
      keys.add(key);
      entries.push([key, value(child, id), id]);
      parent = id;
      id = child.next;
    }
    return entries;
  }
  function failSettingsRow(blockId: string): never {
    throw new Dsl4BlockSourceError(
      'K4-BLOCK-SOURCE-GRAPH-001',
      'kamishibaiConfig accepts configuration definitions only',
      {blockId, cause: {code: 'K4-SETTINGS-ROW-001'}},
    );
  }
  function declarations(
    start: string | null,
    initialParent: string,
    enabled: boolean,
    depth = 0,
    config = false,
  ) {
    if (depth > 32) fail('Section nesting exceeds its limit');
    let parent = initialParent;
    let id = start;
    while (id !== null) {
      if (typeof id !== 'string') fail('Invalid source chain');
      const block = readBlock(id, parent);
      if (enabled) activeBlockIds.add(id);
      if (config && block.opcode !== `${prefix}useSection`) {
        const definition = definitionByOpcode.get(block.opcode);
        const path =
          block.opcode === `${prefix}property` ? parseJson(input(block, 'PATH'), id) : undefined;
        if (!(
          (definition && dsl4ConfigDefinitionKeys.has(definition.path[0]!)) ||
          (Array.isArray(path) && dsl4ConfigDefinitionKeys.has(String(path[0])))
        ))
          failSettingsRow(id);
      }
      if (block.opcode === `${prefix}useSection` && sectionHoldsIncludes(block)) {
        // "Use this part" around includeBlocks is kept in the YAML as an invalidate section of
        // include, so turning it off keeps the documents and turning it on composes them again.
        if (depth) fail('includeBlocks must stay outside nested sections', id);
        if (config) failSettingsRow(id);
        const condition = sectionCondition(block);
        const selected = condition !== false;
        startIncludes(id);
        const sectionPaths: string[] = [];
        const childIds: string[] = [];
        let childParent = id;
        for (let child = substack(block); child !== null;) {
          const childBlock = readBlock(child, childParent);
          if (!isDsl4IncludeBlocks(childBlock.opcode))
            fail('A section around includeBlocks may contain only includeBlocks', child);
          if (enabled && selected) activeBlockIds.add(child);
          sectionPaths.push(resolveInclude!(child));
          childIds.push(child);
          childParent = child;
          child = childBlock.next;
        }
        includeEntries.push({
          entry: {condition, paths: sectionPaths},
          blockId: id,
          childIds,
        });
      } else if (block.opcode === `${prefix}useSection`) {
        const selected = sectionEnabled(block);
        declarations(substack(block), id, enabled && selected, depth + 1, config);
      } else if (isDsl4IncludeBlocks(block.opcode)) {
        if (depth) fail('includeBlocks must stay outside definition sections', id);
        startIncludes(id);
        includeEntries.push({entry: resolveInclude!(id), blockId: id, childIds: []});
      } else if (block.opcode === `${prefix}localizationSettings`) {
        const entries = readLocalizedBranch(block, id, 'localizationTrack', 'LOCALE', (track) =>
          String(input(track, 'DOCUMENT')),
        );
        if (enabled) {
          assignProperty(
            ['localization'],
            {default: String(input(block, 'DEFAULT')), tracks: Object.fromEntries(entries)},
            id,
          );
          for (const [locale, , trackId] of entries)
            onSourceLocation?.(['localization', 'tracks', locale], trackId);
        }
      } else if (block.opcode === `${prefix}localizedSceneLines`) {
        const scene = localizedField(block, 'SCENE');
        if (forbiddenKeys.has(scene)) fail('Invalid localized scene ID', id);
        const entries = readLocalizedBranch(
          block,
          id,
          'localizedLine',
          'LINE',
          (line, lineBlockId) => {
            const mode = localizedField(line, 'MODE');
            const text = String(input(line, 'SUBTITLE'));
            if (mode !== 'off' && mode !== 'text')
              fail('Subtitle mode must be text or off', lineBlockId);
            const subtitle = mode === 'off' ? null : decodeLocalizedBlockText(text);
            const voice = localizedField(line, 'VOICE');
            return {
              subtitle,
              voiceAsset: voice === dsl4LocalizedNoVoice || voice === '' ? null : voice,
            };
          },
        );
        if (enabled) {
          assignProperty(['lines', scene], Object.fromEntries(entries), id);
          for (const [line, , lineId] of entries)
            onSourceLocation?.(['lines', scene, line], lineId);
        }
      } else if (block.opcode === `${prefix}localizedSceneLabels`) {
        const scene = localizedField(block, 'SCENE');
        if (forbiddenKeys.has(scene)) fail('Invalid localized scene ID', id);
        const entries = readLocalizedBranch(block, id, 'localizedLabel', 'LABEL', (label) =>
          decodeLocalizedBlockText(String(input(label, 'TEXT'))),
        );
        if (enabled) {
          assignProperty(['labels', scene], Object.fromEntries(entries), id);
          for (const [label, , labelBlockId] of entries)
            onSourceLocation?.(['labels', scene, label], labelBlockId);
        }
      } else if (block.opcode === `${prefix}property`) {
        const path = parseJson(input(block, 'PATH'), id);
        if (
          !Array.isArray(path) ||
          path.length < 1 ||
          path.length > 2 ||
          path.some((key) => typeof key !== 'string' || forbiddenKeys.has(key)) ||
          path[0] === 'scenes'
        ) {
          fail('Invalid story property path', id);
        }
        const value = parseJson(input(block, 'VALUE'), id);
        if (enabled) assignProperty(path as string[], value, id);
      } else if (definitionByOpcode.has(block.opcode)) {
        const definition = definitionByOpcode.get(block.opcode)!;
        const path = [...definition.path];
        if (definition.defaultName !== undefined) {
          const name = String(input(block, 'NAME'));
          if (
            !name.length ||
            forbiddenKeys.has(name) ||
            (!['asset', 'localizedPoseGuide'].includes(definition.opcode) &&
              !/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(name))
          )
            fail(`Invalid ${definition.opcode} name`, id);
          path.push(name);
        }
        const value = parseJson(input(block, 'VALUE'), id);
        if (definition.opcode === 'variable' || definition.opcode === 'constant') {
          if (
            !['string', 'number', 'boolean'].includes(typeof value) ||
            (typeof value === 'number' && !Number.isFinite(value))
          )
            fail(
              `${definition.opcode === 'variable' ? 'Variable' : 'Constant'} definition must contain a finite number, boolean or string`,
              id,
            );
        } else if (definition.opcode === 'actor') {
          if (typeof value !== 'string' || !value.length)
            fail('Actor definition must contain an asset ID string', id);
        } else if (definition.opcode === 'asset') {
          if (!isRecord(value) && (typeof value !== 'string' || !value.length))
            fail('Asset definition must contain a JSON object or shorthand string', id);
        } else if (!isRecord(value)) {
          fail(`${definition.opcode} definition must contain a JSON object`, id);
        }
        if (enabled) assignProperty(path, value, id);
      } else if (block.opcode === `${prefix}actionFragment`) {
        if (depth) fail('An action fragment must stay outside definition sections', id);
        if (Object.hasOwn(source, 'actions')) fail('A document holds one action fragment', id);
        const actions = actionChain(substack(block), id, enabled);
        assignProperty(['actions'], actions, id);
      } else if (block.opcode === `${prefix}scene`) {
        if (depth) fail('Scenes must stay outside definition sections', id);
        const name = String(input(block, 'SCENE'));
        if (forbiddenKeys.has(name) || Object.hasOwn(scenes, name))
          fail('Duplicate or invalid scene name', id);
        const properties = recordJson(block, 'PROPERTIES');
        if (Object.hasOwn(properties, 'actions'))
          fail('Scene actions must come from connected blocks', id);
        const actions = actionChain(substack(block), id, enabled);
        scenes[name] = Object.keys(properties).length ? {...properties, actions} : actions;
        if (enabled) onSourceLocation?.(['scenes', name], id);
      } else fail(`Unsupported story declaration opcode: ${block.opcode}`, id);
      parent = id;
      id = block.next;
    }
  }
  // Read implicit configuration includes through the same graph and duplicate-property checks.
  for (const configHatId of configHatIds) {
    if (visited.has(configHatId)) fail('Configuration hat is repeated', configHatId);
    const configHat = blocks[configHatId];
    if (
      !isRecord(configHat) ||
      !isDsl4ConfigBlockSourceHat(configHat.opcode) ||
      configHat.topLevel !== true ||
      configHat.parent !== null ||
      configHat.shadow !== false ||
      !isRecord(configHat.inputs) ||
      Object.keys(configHat.inputs).some((key) => key !== 'LABEL') ||
      (typeof configHat.next !== 'string' && configHat.next !== null)
    ) {
      fail('Configuration hat has invalid connections or inputs', configHatId);
    }
    visited.add(configHatId);
    activeBlockIds.add(configHatId);
    declarations(configHat.next as string | null, configHatId, true, 0, true);
  }
  declarations((blocks[hatId] as Block).next, hatId, true);
  writeIncludes();
  if (Object.keys(scenes).length) source.scenes = scenes;
  function visitLocation(value: unknown, path: (string | number)[]) {
    if (value === null || typeof value !== 'object') return;
    const id = locations.get(value);
    if (id) onSourceLocation?.(path, id);
    if (Array.isArray(value))
      value.forEach((child, index) => visitLocation(child, [...path, index]));
    else Object.entries(value).forEach(([key, child]) => visitLocation(child, [...path, key]));
  }
  if (onSourceLocation) visitLocation(source, []);
  const yaml = stringify(source, {lineWidth: 0});
  return hasSections
    ? appendDsl4SectionAuthoringState(yaml, {
        version: 1,
        activeBlockIds: [...activeBlockIds],
        source,
        hatId,
        blocks: Object.fromEntries([...visited].map((id) => [id, blocks[id]])),
      })
    : yaml;
}
