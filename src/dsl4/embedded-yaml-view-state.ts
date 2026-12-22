import {decodeSourceDocumentReference} from '@kubohiroya/turbowarp-document-data/composition';
import {readKamishibaiDocumentViewSource} from './embedded-yaml-project-views.js';
import {readKamishibaiGraphPreviewSources} from './embedded-yaml-graph-views.js';
import {kamishibaiDocumentOwner} from './embedded-yaml-document-owner.js';
import {
  readEmbeddedYamlSourceGraphRecord,
  sourceGraphDocumentId,
  sourceGraphDocumentPath,
} from './embedded-yaml-source-graph.js';
import {
  assertKamishibaiIncludesUsed,
  assertKamishibaiSettingsHatsUsed,
  kamishibaiMixedStoryProblem,
  type KamishibaiUnusedBlocksListener,
} from './settings-hats.js';
import {validateKamishibaiEmbeddedYamlRoot} from './embedded-yaml-root-validation.js';
import type {Dsl4SourceFrontend} from './source-frontend.js';
export {
  activeKamishibaiDocumentView,
  kamishibaiDocumentOwner,
} from './embedded-yaml-document-owner.js';
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
/** Clean views may run; unreadable, stale or edited views cannot consume older canonical text. */
export function assertKamishibaiDocumentSourceReady(
  project: Record<string, unknown>,
  options: {
    sourceFrontend?: Dsl4SourceFrontend;
    /** Playback passes it: a work whose block script has always played goes on playing. */
    onUnusedBlocks?: KamishibaiUnusedBlocksListener;
  } = {},
): void {
  const mixed = kamishibaiMixedStoryProblem(project);
  if (!mixed) return assertDocumentSourceReady(project, options);
  if (!options.onUnusedBlocks) throw mixed;
  try {
    assertDocumentSourceReady(project, options);
  } catch {
    throw mixed;
  }
  options.onUnusedBlocks(mixed);
}

function assertDocumentSourceReady(
  project: Record<string, unknown>,
  options: {sourceFrontend?: Dsl4SourceFrontend},
): void {
  assertKamishibaiIncludesUsed(project);
  const selected = kamishibaiDocumentOwner(project);
  if (!selected) return;
  assertKamishibaiSettingsHatsUsed(project);
  const metadata = record(selected.owner.editorViews) ? selected.owner.editorViews : {};
  const views = record(metadata.views) ? metadata.views : {};
  const active = Object.entries(views).filter(
    ([, view]) => !record(view) || view.activeKind !== 'source',
  );
  if (!active.length) return;
  try {
    validateKamishibaiEmbeddedYamlRoot(project, {allowLegacySingle: true});
    const graph =
      selected.owner.sourceDocuments === undefined
        ? null
        : readEmbeddedYamlSourceGraphRecord(selected.owner.sourceDocuments);
    const references = active.map(([encoded, view]) => {
      if (!record(view) || !['yaml-blocks', 'schema-blocks'].includes(String(view.activeKind)))
        throw new Error('An active document representation is unknown.');
      return decodeSourceDocumentReference(encoded);
    });
    // Every script view reads the whole project, so a story with many modules must read them in
    // one pass: checking each module on its own repeats that work per module and can stall the
    // page for tens of seconds when the story starts.
    const visibleSources = graph
      ? readKamishibaiGraphPreviewSources(project, {
          providerId: references[0]!.providerId,
          documentId: sourceGraphDocumentId(graph, graph.entryPath),
        })
      : null;
    for (const reference of references) {
      const path = graph ? sourceGraphDocumentPath(graph, reference.documentId) : '';
      const expected = graph
        ? graph.files[path]!.source
        : record(selected.owner.source)
          ? selected.owner.source.text
          : undefined;
      const visible = visibleSources
        ? visibleSources[path]
        : readKamishibaiDocumentViewSource(project, reference, options.sourceFrontend);
      if (typeof expected !== 'string' || visible !== expected)
        throw new Error('The visible document differs from its canonical source.');
    }
  } catch (cause) {
    throw Object.assign(
      new Error(
        'Reflect edited or stale document block views into source before running or packaging this story.',
      ),
      {code: 'K4-SOURCE-VIEW-UNAPPLIED', cause},
    );
  }
}
