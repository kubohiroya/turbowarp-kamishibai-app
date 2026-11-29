import {isMap, isScalar, parseAllDocuments} from 'yaml';

/**
 * Whether an entry source references other documents and must be read as a Source Graph.
 *
 * Include needs no opt-in: a source that names other sources is composed with them, and a source
 * that does not is read on its own exactly as before, so its packaged text stays the authored text.
 * A source this cannot read as one YAML mapping is left to the single-source frontend, which owns
 * the diagnostic for it.
 */
export function dsl4SourceDeclaresIncludes(source: string): boolean {
  try {
    const documents = parseAllDocuments(source, {prettyErrors: false, version: '1.2'});
    const document = documents[0];
    if (documents.length !== 1 || !document || document.errors.length > 0) return false;
    if (!isMap(document.contents)) return false;
    if (document.contents.has('include')) return true;
    const tracks = document.getIn(['localization', 'tracks'], true);
    return (
      isMap(tracks) &&
      tracks.items.some(({value}) => isScalar(value) && typeof value.value === 'string')
    );
  } catch {
    return false;
  }
}
