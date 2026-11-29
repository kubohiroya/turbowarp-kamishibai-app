import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {assertPublishablePages} from './assert-publishable-pages.ts';
import {requestPagesBuild} from './request-pages-build.ts';

/** This runs from the tagged checkout, but comes from the workflow revision, not the tag. */
export function requestRecoveredPagesBuild(
  pagesCommit: string,
  releaseSha: string,
  {
    verifyRelease = assertPublishablePages,
    request = requestPagesBuild,
  }: {verifyRelease?: typeof assertPublishablePages; request?: typeof requestPagesBuild} = {},
) {
  return request(pagesCommit, releaseSha, {
    assertCurrent: () => {
      assert.equal(verifyRelease().sha, releaseSha, 'The verified release commit changed.');
    },
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const [pagesCommit, releaseSha] = process.argv.slice(2);
  assert(pagesCommit && releaseSha);
  const build = await requestRecoveredPagesBuild(pagesCommit, releaseSha);
  console.log(JSON.stringify({commit: build.commit, status: build.status, url: build.url}));
}
