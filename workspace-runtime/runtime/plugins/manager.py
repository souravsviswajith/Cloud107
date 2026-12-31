import logging
import re
from typing import Dict, Any, List

logger = logging.getLogger(__name__)

PLUGIN_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
MAX_CONFIG_ITEMS = 64

class PluginManager:
    def __init__(self):
        self.plugins: Dict[str, Any] = {}

    def discover_plugins(self):
        # Plugin discovery and executable loading are intentionally not implemented.
        return []

    def load_plugin(self, name: str, config: Dict[str, Any]) -> bool:
        if not isinstance(name, str) or not PLUGIN_NAME_PATTERN.fullmatch(name):
            return False
        if not isinstance(config, dict) or len(config) > MAX_CONFIG_ITEMS:
            return False
        logger.info("Registering inert plugin metadata: %s", name)
        self.plugins[name] = {"status": "registered", "config": config}
        return True

    def unload_plugin(self, name: str) -> bool:
        if name in self.plugins:
            logger.info("Unregistering plugin metadata: %s", name)
            del self.plugins[name]
            return True
        return False

    def get_plugin_status(self) -> List[Dict[str, Any]]:
        return [{"name": name, "status": info["status"]} for name, info in self.plugins.items()]
