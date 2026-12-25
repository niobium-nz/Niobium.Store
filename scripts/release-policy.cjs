const HASH = /^[0-9a-f]{40}$/;

// Only an actual protected squash merge to this repository's main can release.
// Use the trusted push event, not repository secrets on pull_request_target.
async function mergedMainPush(context, github, { current = false, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const { eventName, ref, sha, payload, repo } = context;
  const repository = `${repo.owner}/${repo.repo}`.toLowerCase();
  const { before, after } = payload;
  if (eventName !== 'push' || ref !== 'refs/heads/main' || payload.ref !== ref ||
      payload.repository?.full_name?.toLowerCase() !== repository ||
      payload.created !== false || payload.deleted !== false || payload.forced !== false ||
      !HASH.test(sha ?? '') || !HASH.test(before ?? '') || before === '0'.repeat(40) ||
      before === sha || after !== sha) {
    throw new Error('An immutable non-forced push to this repository main is required.');
  }
  const { data: commit } = await github.rest.repos.getCommit({ ...repo, ref: sha });
  if (commit.sha !== sha || commit.parents?.length !== 1 || commit.parents[0].sha !== before) {
    throw new Error('The release must be one protected squash commit on the previous main tip.');
  }
  // GitHub may index the PR association shortly after the merge's push event.
  // Recheck a missing association for a bounded period; no association means no release.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: pulls } = await github.rest.repos.listPullRequestsAssociatedWithCommit({ ...repo, commit_sha: sha, per_page: 100 });
    const matches = pulls.filter(pr => pr.merged_at && pr.merge_commit_sha === sha &&
      pr.base?.ref === 'main' && pr.base?.sha === before && pr.base?.repo?.full_name?.toLowerCase() === repository);
    if (matches.length > 1) throw new Error('Ambiguous merged PR association.');
    if (matches.length === 1) {
      if (!current) return { before, sha, current: true };
      const { data: branch } = await github.rest.repos.getBranch({ ...repo, branch: 'main' });
      if (!HASH.test(branch.commit?.sha ?? '')) throw new Error('Cannot verify current main.');
      return { before, sha, current: branch.commit.sha === sha };
    }
    if (attempt < 4) await wait(1000 * (2 ** attempt));
  }
  throw new Error('No exact merged PR to the protected main base was found.');
}

module.exports = { mergedMainPush };
