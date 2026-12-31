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
