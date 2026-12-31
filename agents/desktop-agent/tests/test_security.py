import hashlib
import hmac
import json
import os
import tempfile
import time
import unittest
from unittest.mock import patch

from agent.authentication.auth import AuthenticationManager
from agent.config.settings import settings
from agent.files.transfer import FileTransferManager


class AgentAuthenticationTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_agent_token_fails_closed(self):
        with patch.object(settings, "AGENT_TOKEN", ""):
            manager = AuthenticationManager()
            with self.assertRaisesRegex(RuntimeError, "AGENT_TOKEN must be configured"):
                await manager.authenticate()

    def test_valid_hmac_message_is_accepted_once(self):
        manager = AuthenticationManager()
        manager.jwt_token = "unit-test-shared-secret"
        message = {
            "type": "screenshot",
            "payload": {},
            "timestamp": int(time.time()),
            "nonce": "nonce-0123456789abcdef",
        }
        canonical = json.dumps(message, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        message["signature"] = hmac.new(manager.jwt_token.encode(), canonical, hashlib.sha256).hexdigest()

        self.assertTrue(manager.verify_server_message(message))
        self.assertFalse(manager.verify_server_message(message))

    def test_stale_or_unsigned_messages_are_rejected(self):
        manager = AuthenticationManager()
        manager.jwt_token = "unit-test-shared-secret"
        stale = {
            "type": "shutdown_agent",
            "payload": {},
            "timestamp": int(time.time()) - 120,
            "nonce": "nonce-0123456789abcdef",
            "signature": "0" * 64,
        }
        self.assertFalse(manager.verify_server_message(stale))
        self.assertFalse(manager.verify_server_message({"type": "shutdown_agent"}))


class AgentFileTransferTests(unittest.TestCase):
    def test_workspace_path_traversal_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            with patch.dict(os.environ, {"USERPROFILE": temp}):
                manager = FileTransferManager()
                with self.assertRaises(ValueError):
                    manager._resolve_workspace_path("../outside.txt")
                with self.assertRaises(ValueError):
                    manager._resolve_workspace_path("..\\outside.txt")
                with self.assertRaises(ValueError):
                    manager._resolve_workspace_path("C:\\Windows\\win.ini")

    def test_workspace_upload_and_download_stay_in_workspace(self):
        with tempfile.TemporaryDirectory() as temp:
            with patch.dict(os.environ, {"USERPROFILE": temp}):
                manager = FileTransferManager()
                self.assertTrue(manager.upload("docs/readme.txt", b"safe content"))
                self.assertEqual(manager.download("docs/readme.txt"), b"safe content")


if __name__ == "__main__":
    unittest.main()
