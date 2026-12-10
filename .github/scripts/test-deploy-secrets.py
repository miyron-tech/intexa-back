#!/usr/bin/env python3
"""Check CI connection secret parsing without running SSH or exposing credentials."""
import os
from pathlib import Path
import subprocess
import unittest

SCRIPT = Path(__file__).with_name('deploy-from-ci.sh').read_text().split('work=$(mktemp -d)')[0]

class SecretTests(unittest.TestCase):
    def run_config(self, host, user):
        env = dict(os.environ, DEPLOY_HOST=host, DEPLOY_USER=user,
                   DEPLOY_SSH_KEY='test-key', DEPLOY_KNOWN_HOSTS='test-host',
                   DEPLOY_COMPONENT='frontend', GITHUB_SHA='a'*40)
        return subprocess.run(['bash', '-c', SCRIPT + '\nprintf "%s@%s" "$DEPLOY_USER" "$DEPLOY_HOST"'], env=env, capture_output=True, text=True)

    def test_plain(self):
        r=self.run_config('5.101.179.107','root')
        self.assertEqual(r.returncode,0)
        self.assertEqual(r.stdout,'root@5.101.179.107')

    def test_pasted_whitespace(self):
        r=self.run_config(' \r\n5.101.179.107\r\n','\troot\n ')
        self.assertEqual(r.returncode,0)
        self.assertEqual(r.stdout,'root@5.101.179.107')

    def test_invalid(self):
        for host,user in [('5.101.179.107','ro ot'),('5.101.179.107','root\nother'),('https://5.101.179.107','root'),('5.101.179.107:22','root'),('   ','root'),('5.101.179.107','\r\n')]:
            with self.subTest(host=host,user=user):
                self.assertNotEqual(self.run_config(host,user).returncode,0)

if __name__ == '__main__':
    unittest.main()
