import {cp, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {
  NAVIGATION_CONTRACT_JSON_URL,
  SITE_SHELL_CSS_URL,
  replaceSiteHeader,
} from '@kubohiroya/turbowarp-plus-site-header/kamishibai';

export async function findHtmlFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, {withFileTypes: true});
  const nestedFiles = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return findHtmlFiles(entryPath);
      }
      return entry.isFile() && entry.name.endsWith('.html') ? [entryPath] : [];
    }),
  );
  return nestedFiles.flat();
}

// Enumerate the tagged site's source pages. Player and lesson HTML in the release
// output is independent and must never receive site navigation.
export async function installSiteHeaders(siteSource: string, output: string) {
  for (const file of await findHtmlFiles(siteSource)) {
    const relative = path.relative(siteSource, file).split(path.sep).join('/');
    const target = path.join(output, relative);
    const source = await readFile(target, 'utf8');
    const updated = replaceSiteHeader(source, {
      site: 'turbowarp-kamishibai-app',
      pathname: '/turbowarp-kamishibai-app/' + relative.replace(/(^|\/)index\.html$/u, '$1'),
      assetBase: '../'.repeat(relative.split('/').length - 1),
    });
    if (source !== updated) await writeFile(target, updated);
  }
  const contract = path.join(output, 'contracts/navigation-contract.json');
  await mkdir(path.dirname(contract), {recursive: true});
  await Promise.all([
    cp(SITE_SHELL_CSS_URL, path.join(output, 'site-shell.css')),
    cp(NAVIGATION_CONTRACT_JSON_URL, contract),
  ]);
}
