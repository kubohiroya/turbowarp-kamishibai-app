import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

interface DeploymentOptions {
  message?: string;
  repo?: string;
  user?: {name: string; email: string};
}

interface PagesPublisher {
  publish(
    directory: string,
    options: DeploymentOptions & {history: boolean},
    callback: (error?: Error) => void,
  ): Promise<unknown> | undefined;
}

/**
 * Publish the site exactly as built. The site carries only the current release: earlier SB3s,
 * players and runtimes are on their GitHub Releases and npm packages, so a deployment removes
 * whatever the build no longer writes.
 */
export async function deploySite(directory: string, options: DeploymentOptions = {}) {
  const publisher = createRequire(import.meta.url)('gh-pages') as PagesPublisher;
  const sourceDirectory = path.resolve(directory);
  await new Promise<void>((resolve, reject) => {
    const pending = publisher.publish(sourceDirectory, {...options, history: true}, (error) =>
      error ? reject(error) : resolve(),
    );
    pending?.catch(reject);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await deploySite(fileURLToPath(new URL('../site-dist/', import.meta.url)));
  console.log('Published GitHub Pages with the current release.');
}
