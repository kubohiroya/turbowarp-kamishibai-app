export function readDsl4BrowserPreferredLanguages(
  navigator?: Readonly<{language?: string; languages?: readonly string[]}>,
): readonly string[] {
  if (navigator?.languages?.length) return [...navigator.languages];
  return navigator?.language ? [navigator.language] : [];
}
