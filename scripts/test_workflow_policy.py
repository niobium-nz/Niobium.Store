"""Exercise actual workflow trigger, exact source and secret-use gates."""
import ast
from pathlib import Path
import re
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[1]


def workflow(name):
    return yaml.load((ROOT / '.github/workflows' / name).read_text(), Loader=yaml.BaseLoader)


def selected(expression, event, ref='refs/heads/feature/nested'):
    values = {'github.event_name': event, 'github.ref': ref}
    expression = re.sub(r'github\.[a-z_.]+', lambda match: repr(values[match.group()]), expression)
    expression = expression.replace('&&', ' and ').replace('||', ' or ')
    expression = re.sub(r'\btrue\b', 'True', expression)
    expression = re.sub(r'\bfalse\b', 'False', expression)
    tree = ast.parse(expression, mode='eval')
    allowed = (ast.Expression, ast.BoolOp, ast.And, ast.Or, ast.Compare, ast.Eq, ast.NotEq, ast.Constant)
    if any(not isinstance(node, allowed) for node in ast.walk(tree)):
        raise AssertionError('Unsupported workflow condition; extend the test explicitly.')
    return eval(compile(tree, '<workflow-condition>', 'eval'), {'__builtins__': {}}, {})


class WorkflowPolicyTests(unittest.TestCase):
    def test_production_and_packages_require_trusted_main_push_and_exact_merge_gate(self):
        for name, job in [('azure-deploy.yml', 'prod'), ('package-publish.yml', 'prod-release')]:
            config = workflow(name)
            self.assertEqual(set(config['on']), {'push'})
            self.assertEqual(config['on']['push']['branches'], ['**'] if name.startswith('azure') else ['main'])
            condition = config['jobs'][job]['if']
            for event in ['push', 'pull_request', 'pull_request_target', 'workflow_dispatch', 'workflow_run']:
                for ref in ['refs/heads/main', 'refs/heads/release', 'refs/pull/1/merge', 'refs/tags/main']:
                    with self.subTest(workflow=name, event=event, ref=ref):
                        self.assertEqual(selected(condition, event, ref), event == 'push' and ref == 'refs/heads/main')
            steps = config['jobs'][job]['steps']
            self.assertEqual(steps[0]['name'], 'Checkout')
            self.assertEqual(steps[0]['with']['ref'], '${{ github.sha }}')
            self.assertEqual(steps[0]['with']['persist-credentials'], 'false')
            self.assertIn('mergedMainPush(context, github', steps[1]['with']['script'])
            self.assertIn("require('./scripts/release-policy.cjs')", steps[1]['with']['script'])
            self.assertEqual(steps[1]['uses'], 'actions/github-script@v8')
            self.assertNotIn('secrets.', str(steps[:2]))

    def test_feature_branches_only_build_and_deploy_test(self):
        config = workflow('azure-deploy.yml')
        for job in ['build', 'test']:
            condition = config['jobs'][job]['if']
            self.assertTrue(selected(condition, 'push'))
            self.assertFalse(selected(condition, 'push', 'refs/heads/main'))
            self.assertFalse(selected(condition, 'pull_request_target'))
            self.assertFalse(selected(condition, 'pull_request'))
        self.assertEqual(config['jobs']['test']['needs'], 'build')
        self.assertEqual(config['permissions'], {'contents': 'read'})
        self.assertEqual(config['concurrency']['cancel-in-progress'], 'false')
        self.assertEqual(config['concurrency']['queue'], 'max')
        self.assertEqual(config['concurrency']['group'], "${{ github.ref == 'refs/heads/main' && 'production-deployment' || 'test-deployment' }}")
        self.assertEqual(config['env']['SourceRevisionId'], '${{ github.sha }}')

    def test_production_has_only_health_verification_not_order_fixtures(self):
        config = workflow('azure-deploy.yml')
        prod = config['jobs']['prod']
        verify = next(step for step in prod['steps'] if step.get('name') == 'Run production read-only verification')
        self.assertIn('scripts/read-only-deployment.py', verify['run'])
        self.assertEqual(verify['env']['READONLY_EXPECTED_COMMIT'], '${{ github.sha }}')
        rendered = str(prod)
        for forbidden in ['npm test', 'TEST_NOTIFICATION_RECIPIENT', 'fixture-config.js', 'IntegrationTests']:
            self.assertNotIn(forbidden, rendered)
        self.assertEqual(prod['environment'], 'prod')
        self.assertEqual(prod['permissions'], {'contents':'read','pull-requests':'read','id-token':'write'})

    def test_packages_are_merge_only_and_unchanged_contracts_skip_publish(self):
        config = workflow('package-publish.yml')
        self.assertEqual(set(config['jobs']), {'prod-release'})
        self.assertEqual(config['permissions'], {'contents':'read','pull-requests':'read','id-token':'write'})
        steps = config['jobs']['prod-release']['steps']
        self.assertEqual(steps[0]['with']['fetch-depth'], '0')
        self.assertIn('contractsChanged(sha, before)', steps[1]['with']['script'])
        self.assertEqual(steps[1]['name'], 'Identify changed package projects')
        for step in steps[2:]:
            self.assertEqual(step['if'], "steps.changes.outputs.contracts == 'true'")

    def test_production_gate_rejects_stale_merge_before_credentials_or_publish(self):
        prod = workflow('azure-deploy.yml')['jobs']['prod']
        gate = prod['steps'][1]
        self.assertEqual(gate['id'], 'merge')
        self.assertIn('mergedMainPush(context, github, { current: true })', gate['with']['script'])
        for step in prod['steps'][2:]:
            if not step.get('uses', '').startswith('actions/upload-artifact@'):
                self.assertEqual(step['if'], "steps.merge.outputs.current == 'true'")


if __name__ == '__main__':
    unittest.main()
