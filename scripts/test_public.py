import tempfile
import unittest
from pathlib import Path

from check_public import findings


class PublicationSafety(unittest.TestCase):
    def test_private_values_are_never_echoed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            content = root / "src/content/posts"
            content.mkdir(parents=True)
            assets = root / "public"
            assets.mkdir()
            example = "s." + "x" * 24
            (content / "demo.md").write_text("code\nVAULT_TOKEN: " + example)
            (assets / "example.pem").write_bytes(b"-----BEGIN " + b"RSA PRIVATE KEY-----")
            self.assertEqual(list(findings(root)), [
                "src/content/posts/demo.md:2 — possible Vault token",
                "public/example.pem:1 — possible private key",
            ])

    def test_published_tutorial_examples(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "public").mkdir()
            (root / "public/example.txt").write_text("\n".join([
                "Unseal Key 1: " + "x" * 44,
                "dns_azure_sp_client_secret = " + "x" * 36,
                "kubeadm join --token " + "a" * 6 + "." + "b" * 16,
                "  secret: " + "x" * 40,
            ]))
            self.assertEqual(len(list(findings(root))), 4)

    def test_placeholders_and_public_ids_are_allowed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "public").mkdir()
            (root / "public/demo.txt").write_text(
                'VAULT_TOKEN: "<your-vault-token>"\nG-1234567890\n-----BEGIN PUBLIC KEY-----')
            self.assertEqual(list(findings(root)), [])

    def test_kubernetes_static_tokens_require_credential_context(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            content = root / "src/content/posts"
            content.mkdir(parents=True)
            value = "ab" * 10
            (content / "example.md").write_text("\n".join([
                f'# kubectl -s=https://example.com --token="{value}" get nodes',
                f"kubectl --token '{value}' get pods",
                f"kubectl --token={value} get ns",
                f"echo {value},demo,1 > tokens.csv",
                'kubectl --token="$TOKEN" get nodes',
                "kubectl --token <your-token> get pods",
                'echo "$TOKEN,demo,1" > tokens.csv',
                f"git show {value}",
                f"kubectl set image deployment/demo web=demo:{value}",
                f"echo {value},demo,1",
            ]))
            self.assertEqual(list(findings(root)), [
                f"src/content/posts/example.md:{n} — possible Kubernetes static token"
                for n in range(1, 5)
            ])
