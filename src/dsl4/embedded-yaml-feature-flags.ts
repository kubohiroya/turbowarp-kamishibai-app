interface DocumentViewsStartupEnvironment {
  readonly TW_EMBEDDED_DOCUMENT_VIEWS?: unknown;
  readonly location?: {readonly search?: unknown};
}

/** Read only the launch environment; document/project data cannot enable this capability. */
export function readEmbeddedYamlDocumentViewsFlag(
  environment: DocumentViewsStartupEnvironment = globalThis as DocumentViewsStartupEnvironment,
): boolean {
  if (typeof environment.TW_EMBEDDED_DOCUMENT_VIEWS === 'boolean')
    return environment.TW_EMBEDDED_DOCUMENT_VIEWS;
  const search = environment.location?.search;
  const value =
    typeof search === 'string' ? new URLSearchParams(search).get('twPlusYamlEditor') : null;
  return value !== '0' && value !== 'false';
}

/** Fixed once when the owner runtime starts; pure source codecs do not read this environment. */
export const documentViewsEnabledAtStartup = readEmbeddedYamlDocumentViewsFlag();
