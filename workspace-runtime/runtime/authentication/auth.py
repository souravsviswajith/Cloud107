import logging
import re
import time
from collections import deque
from runtime.configuration.settings import settings

logger = logging.getLogger(__name__)
NONCE_PATTERN = re.compile(r"^[A-Za-z0-9_-]{16,128}$")
MAX_CLOCK_SKEW_SECONDS = 30
MAX_REPLAY_CACHE = 4096

class AuthenticationManager:
    def __init__(self):
        self.jwt_token = ""
        self._seen_nonces = set()
        self._nonce_order = deque()

    async def authenticate(self) -> bool:
        token = settings.RUNTIME_TOKEN.strip()
        if not token:
            raise RuntimeError("RUNTIME_TOKEN must be configured; unauthenticated runtime connections are disabled")
        self.jwt_token = token
        logger.info("Runtime credential loaded; token contents are not logged")
        return True

    def get_token(self) -> str:
        if not self.jwt_token:
            raise RuntimeError("Runtime is not authenticated")
        return self.jwt_token

    def verify_server_message(self, message: dict) -> bool:
        import hashlib
        import hmac
        import json

        if not self.jwt_token or not isinstance(message, dict):
            return False
        signature = message.get("signature")
        timestamp = message.get("timestamp")
        nonce = message.get("nonce")
        if (
            not isinstance(signature, str)
            or len(signature) != 64
            or not isinstance(timestamp, int)
            or isinstance(timestamp, bool)
            or abs(time.time() - timestamp) > MAX_CLOCK_SKEW_SECONDS
            or not isinstance(nonce, str)
            or not NONCE_PATTERN.fullmatch(nonce)
            or nonce in self._seen_nonces
        ):
            return False

        unsigned = {key: value for key, value in message.items() if key != "signature"}
        canonical = json.dumps(unsigned, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        expected = hmac.new(self.jwt_token.encode("utf-8"), canonical, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, signature):
            return False

        self._seen_nonces.add(nonce)
        self._nonce_order.append(nonce)
        if len(self._nonce_order) > MAX_REPLAY_CACHE:
            expired_nonce = self._nonce_order.popleft()
            self._seen_nonces.discard(expired_nonce)
        return True
