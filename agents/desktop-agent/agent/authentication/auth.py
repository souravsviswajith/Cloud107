import logging
from agent.config.settings import settings

logger = logging.getLogger(__name__)

class AuthenticationManager:
    def __init__(self):
        self.jwt_token = ""

    async def authenticate(self) -> bool:
        token = settings.AGENT_TOKEN.strip()
        if not token:
            raise RuntimeError("AGENT_TOKEN must be configured; unauthenticated agent connections are disabled")
        self.jwt_token = token
        logger.info("Agent credential loaded; token contents are not logged")
        return True

    def get_token(self) -> str:
        if not self.jwt_token:
            raise RuntimeError("Agent is not authenticated")
        return self.jwt_token
