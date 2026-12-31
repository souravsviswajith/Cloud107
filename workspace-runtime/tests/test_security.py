import hashlib
import hmac
import json
import time
import unittest
from unittest.mock import patch

from runtime.authentication.auth import AuthenticationManager
from runtime.configuration.settings import settings
from runtime.policy.engine import PolicyEngine


class RuntimeAuthenticationTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_runtime_token_fails_closed(self):
        with patch.object(settings, "RUNTIME_TOKEN", ""):
            manager = AuthenticationManager()
            with self.assertRaisesRegex(RuntimeError, "RUNTIME_TOKEN must be configured"):
                await manager.authenticate()

    def test_hmac_message_requires_fresh_timestamp_and_unique_nonce(self):
        manager = AuthenticationManager()
        manager.jwt_token = "runtime-test-shared-secret"
        message = {
            "type": "execute_lifecycle_hook",
            "payload": {"hook": "suspend"},
            "timestamp": int(time.time()),
            "nonce": "nonce-0123456789abcdef",
        }
        canonical = json.dumps(message, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        message["signature"] = hmac.new(manager.jwt_token.encode(), canonical, hashlib.sha256).hexdigest()

        self.assertTrue(manager.verify_server_message(message))
        self.assertFalse(manager.verify_server_message(message))


class RuntimePolicyTests(unittest.TestCase):
    def test_empty_allowlist_denies_all_apps(self):
        engine = PolicyEngine()
        self.assertFalse(engine.validate_action("launch_app", {"app_name": "notepad.exe"}))

    def test_explicit_allowlist_allows_only_listed_apps(self):
        engine = PolicyEngine()
        engine.update_policies({"allowed_apps": ["notepad.exe"]})
        self.assertTrue(engine.validate_action("launch_app", {"app_name": "notepad.exe"}))
        self.assertFalse(engine.validate_action("launch_app", {"app_name": "powershell.exe"}))

    def test_blocklist_overrides_allowlist(self):
        engine = PolicyEngine()
        engine.update_policies({
            "allowed_apps": ["notepad.exe", "calc.exe"],
            "blocked_apps": ["calc.exe"],
        })
        self.assertTrue(engine.validate_action("launch_app", {"app_name": "notepad.exe"}))
        self.assertFalse(engine.validate_action("launch_app", {"app_name": "calc.exe"}))


if __name__ == "__main__":
    unittest.main()
