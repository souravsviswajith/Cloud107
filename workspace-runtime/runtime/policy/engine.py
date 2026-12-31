import logging
from typing import Any, Dict, List

logger = logging.getLogger(__name__)

class PolicyEngine:
    _SUPPORTED_POLICIES = {"allowed_apps", "blocked_apps"}

    def __init__(self):
        self.policies: Dict[str, List[str]] = {
            "allowed_apps": [],
            "blocked_apps": [],
        }

    def update_policies(self, new_policies: Dict[str, Any]) -> None:
        if not isinstance(new_policies, dict):
            raise TypeError("Policies must be provided as a dictionary.")

        unsupported = set(new_policies) - self._SUPPORTED_POLICIES
        if unsupported:
            names = ", ".join(sorted(unsupported))
            raise ValueError(f"Unsupported policies are not enforced by this runtime: {names}")

        validated: Dict[str, List[str]] = {}
        for name, values in new_policies.items():
            if not isinstance(values, list) or any(
                not isinstance(value, str) or not value.strip() or len(value) > 128
                for value in values
            ):
                raise ValueError(f"Policy '{name}' must be a list of bounded non-empty strings.")
            if len(values) > 500:
                raise ValueError(f"Policy '{name}' exceeds the maximum entry count.")
            validated[name] = values.copy()

        logger.info("Updating workspace policies")
        self.policies.update(validated)

    def validate_action(self, action: str, context: Dict[str, Any]) -> bool:
        if action != "launch_app":
            return False

        app_name = context.get("app_name")
        if not isinstance(app_name, str) or not app_name.strip():
            return False

        normalized_name = app_name.casefold()
        blocked_apps = {name.casefold() for name in self.policies["blocked_apps"]}
        allowed_apps = {name.casefold() for name in self.policies["allowed_apps"]}

        if normalized_name in blocked_apps:
            return False

        # Empty allowlists are deny-all, never an implicit allow-all policy.
        if not allowed_apps or normalized_name not in allowed_apps:
            return False

        return True
