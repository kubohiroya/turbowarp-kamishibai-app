import {
  definitionRecord as record,
  type collectDsl4DefinitionReferences,
  type Dsl4DefinitionPath,
} from '../dsl4/definition-references.js';
import {storyExecutableValue} from './executable-value.js';

type Source = Record<string, unknown>;

function at(root: unknown, path: Dsl4DefinitionPath): unknown {
  return path.reduce<unknown>(
    (value, part) =>
      value !== null && typeof value === 'object'
        ? (value as Record<string | number, unknown>)[part]
        : undefined,
    root,
  );
}

function setAt(root: Source, path: Dsl4DefinitionPath, value: unknown) {
  (at(root, path.slice(0, -1)) as Record<string | number, unknown>)[path.at(-1)!] = value;
}

/** Remove one key of a section, and the section itself when that empties it. */
function removeEntry(source: Source, section: string, key: string) {
  delete record(source[section])[key];
  if (Object.keys(record(source[section])).length === 0) delete source[section];
}

/**
 * Omit the declarations that the App supplies by itself: an asset named after the project's own
 * costume, an actor without settings, the default cover and the default first scene. Each one is
 * removed only if the story still does exactly the same.
 */
export function simplifyStorySource(
  input: Source,
  {
    normalize,
    references,
  }: {
    normalize: (source: Source) => Readonly<Source>;
    references: (source: Source) => ReturnType<typeof collectDsl4DefinitionReferences>;
  },
): {source: Source; removed: {namespace: string; name: string}[]} {
  let source = structuredClone(input);
  const baseline = storyExecutableValue(normalize(source));
  const removed: {namespace: string; name: string}[] = [];
  const attempt = (namespace: string, name: string, mutate: (copy: Source) => void) => {
    const next = structuredClone(source);
    mutate(next);
    try {
      if (storyExecutableValue(normalize(next)) !== baseline) return;
    } catch {
      // The App rejects the story without this declaration, so it stays.
      return;
    }
    source = next;
    removed.push({namespace, name});
  };
  const {uncertain} = references(source);
  const isProtected = (namespace: string) =>
    uncertain.some((issue) => {
      const last = issue.path.at(-1);
      // The schema's scalar setSkin alternative also visits valid long-form objects.
      const scalarAlternative =
        typeof last === 'string' &&
        last.endsWith('.setSkin') &&
        typeof record(at(source, issue.path)).skin === 'string';
      return issue.namespaces.includes(namespace) && !scalarAlternative;
    });
  for (const [id, raw] of Object.entries(record(source.assets))) {
    const asset = typeof raw === 'string' ? {kind: raw.split(':')[0], name: id} : record(raw);
    if (
      !['backdrop', 'costume', 'sound'].includes(String(asset.kind)) ||
      asset.file !== undefined ||
      asset.source !== undefined ||
      isProtected('assets')
    )
      continue;
    const name = typeof asset.name === 'string' ? asset.name : id;
    attempt('assets', id, (copy) => {
      for (const reference of references(copy).references)
        if (reference.namespace === 'assets' && reference.name === id)
          setAt(copy, reference.path, name);
      removeEntry(copy, 'assets', id);
    });
  }
  if (!isProtected('actors'))
    for (const actor of Object.keys(record(source.actors)))
      attempt('actors', actor, (copy) => removeEntry(copy, 'actors', actor));
  if (source.cover !== undefined)
    attempt('cover', 'cover', (copy) => {
      delete copy.cover;
    });
  if (record(source.variables).startSceneIndex === 1)
    attempt('variables', 'startSceneIndex', (copy) =>
      removeEntry(copy, 'variables', 'startSceneIndex'),
    );
  return {source, removed};
}
