const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mergedMainPush } = require('./release-policy.cjs');
const before = 'a'.repeat(40), sha = 'b'.repeat(40), newer = 'c'.repeat(40);
function fixture() {
  const context = { eventName: 'push', ref: 'refs/heads/main', sha,
    repo: { owner: 'niobium-nz', repo: 'Niobium.Store' }, payload: { before, after: sha,
      ref: 'refs/heads/main', created: false, deleted: false, forced: false,
      repository: { full_name: 'niobium-nz/Niobium.Store' } } };
  const commit = { sha, parents: [{ sha: before }] };
  const pr = { merged_at: '2026-12-26T00:00:00Z', merge_commit_sha: sha, base: {
    ref: 'main', sha: before, repo: { full_name: 'niobium-nz/Niobium.Store' } } };
  const calls = [], results = { commit, pulls: [pr], tip: sha, misses: 0 };
  const github = { rest: { repos: {
    getCommit: async args => { calls.push(['commit',args]); return { data: results.commit }; },
    listPullRequestsAssociatedWithCommit: async args => { calls.push(['pulls',args]); return { data: results.misses-- > 0 ? [] : results.pulls }; },
    getBranch: async args => { calls.push(['branch',args]); return { data: { commit: { sha: results.tip } } }; },
  } } };
  return { context, github, calls, results, pr };
}
const wait = async () => {};

test('only exact squash merge on named main can release; stale production skips', async () => {
  for (const actor of ['maintainer', 'fork-contributor', 'dependabot[bot]']) {
    const { context, github, calls, results, pr } = fixture();
    pr.head = { repo: { full_name: `${actor}/fork` } };
    assert.deepEqual(await mergedMainPush(context, github, { current: true, wait }), {before, sha, current:true});
    assert.deepEqual(calls.map(([name]) => name), ['commit','pulls','branch']);
    assert.equal(calls[0][1].ref, sha);
    assert.equal(calls[1][1].commit_sha, sha);
    results.tip = newer;
    assert.equal((await mergedMainPush(context, github, { current:true, wait })).current, false);
    assert.equal((await mergedMainPush(context, github, { wait })).current, true);
  }
});

test('non-main, PR, forced, created, deleted, wrong repo or invalid push inputs fail before API', async () => {
  const mutations = [c => c.eventName = 'pull_request', c => c.eventName='pull_request_target',
    c => c.eventName='workflow_dispatch', c => c.ref='refs/heads/feature',
    c => c.payload.ref='refs/heads/feature', c => c.payload.created = true,
    c => c.payload.deleted = true, c => c.payload.forced = true,
    c => delete c.payload.forced, c => c.payload.repository.full_name='another/repo',
    c => c.payload.before=sha, c => c.payload.before='0'.repeat(40),
    c => c.payload.after=newer, c => c.sha='main'];
  for (const mutate of mutations) {
    const { context, github, calls } = fixture(); mutate(context);
    await assert.rejects(mergedMainPush(context, github, {wait}), /immutable non-forced push/);
    assert.deepEqual(calls, []);
  }
});

test('wrong parent or multiple parents cannot release', async () => {
  for (const parents of [[{sha:newer}], [{sha:before},{sha:newer}], []]) {
    const { context, github, calls, results } = fixture(); results.commit.parents = parents;
    await assert.rejects(mergedMainPush(context, github, {wait}), /one protected squash commit/);
    assert.deepEqual(calls.map(([name]) => name), ['commit']);
  }
});

test('missing, unmerged, wrong SHA, wrong base/ref/repo and ambiguous PR fail closed', async () => {
  const mutations = [f => f.results.pulls=[], f => f.pr.merged_at=null,
    f => f.pr.merge_commit_sha=newer, f => f.pr.base.sha=newer, f => f.pr.base.ref='feature',
    f => f.pr.base.repo.full_name='other/repo', f => f.results.pulls.push({...f.pr})];
  for (const mutate of mutations) {
    const f=fixture(); mutate(f);
    await assert.rejects(mergedMainPush(f.context, f.github, {current:true,wait}), /No exact merged PR|Ambiguous/);
    assert.equal(f.calls.some(([name])=>name==='branch'), false);
  }
});

test('bounded association indexing retry and invalid branch fail closed', async () => {
  const {context, github, calls, results} = fixture(); results.misses=2;
  assert.equal((await mergedMainPush(context, github, {current:true,wait})).current,true);
  assert.equal(calls.filter(([name])=>name==='pulls').length,3);
  results.tip = 'invalid';
  await assert.rejects(mergedMainPush(context,github,{current:true,wait}), /Cannot verify current main/);
});
