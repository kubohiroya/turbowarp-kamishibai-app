import narrativeSchema from '../../schema/dsl-4-narrative-control.schema.json' with {type: 'json'};
import {createRuntimeExpressionComposition} from '@kubohiroya/turbowarp-runtime-expression/composition';

import {createDsl4SourceFrontend} from './source-frontend.js';
import {dsl4StandardProductionFeatureFlags as standard} from './feature-flags.js';
import {createDsl4RuntimeStateExpressionComposition} from './runtime-variable-surface.js';

/** Compose the pure DSL 4.0 source frontend with the pinned Runtime Expression engine. */
export function createDsl4ProductionSourceFrontend(
  schema: import('ajv').AnySchema,
  options: {
    actionRegistry?: unknown;
    limits?: Record<string, number>;
    createRuntimeExpressionComposition?: () => unknown;
    runtimeStateExpressionsEnabled?: boolean;
    narrativeControlEnabled?: boolean;
    actionMacrosEnabled?: boolean;
    localizedStoryEnabled?: boolean;
  } = {},
) {
  const createComposition =
    options.createRuntimeExpressionComposition ?? createRuntimeExpressionComposition;
  const runtimeStateExpressionsEnabled =
    options.runtimeStateExpressionsEnabled ?? standard.dsl4ExpressionRuntimeState;
  const narrativeControlEnabled = options.narrativeControlEnabled ?? standard.dsl4NarrativeControl;
  const actionMacrosEnabled = options.actionMacrosEnabled ?? standard.dsl4ActionMacros;
  if (typeof runtimeStateExpressionsEnabled !== 'boolean') {
    throw new TypeError('runtimeStateExpressionsEnabled must be boolean');
  }
  return createDsl4SourceFrontend(schema, {
    ...options,
    localizedStoryEnabled: options.localizedStoryEnabled ?? standard.dsl4LocalizedStory,
    narrativeControlEnabled,
    actionMacrosEnabled,
    ...(narrativeControlEnabled || actionMacrosEnabled
      ? {narrativeControlSchema: narrativeSchema}
      : {}),
    createRuntimeExpressionComposition: runtimeStateExpressionsEnabled
      ? () =>
          createDsl4RuntimeStateExpressionComposition({
            composition: createComposition(),
            enabled: true,
          })
      : createComposition,
  });
}
