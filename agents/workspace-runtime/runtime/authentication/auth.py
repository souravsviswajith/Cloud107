import logging
from runtime.configuration.settings import settings

logger = logging.getLogger(__name__)

class AuthenticationManager:
    def __init__(self):
        self.jwt_token = ""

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
        if not isinstance(signature, str) or len(signature) != 64:
            return False
        unsigned = {key: value for key, value in message.items() if key != "signature"}
        canonical = json.dumps(unsigned, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        expected = hmac.new(self.jwt_token.encode("utf-8"), canonical, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature)
