import pytest
from runtime.policy.engine import PolicyEngine


def test_blocked_apps_are_rejected():
    engine = PolicyEngine()
    engine.update_policies({"blocked_apps": ["calc.exe"]})

    assert not engine.validate_action("launch_app", {"app_name": "calc.exe"})
    assert engine.validate_action("launch_app", {"app_name": "notepad.exe"})


def test_allowed_apps_are_enforced_as_an_allowlist():
    engine = PolicyEngine()
    engine.update_policies({"allowed_apps": ["notepad.exe"]})

    assert engine.validate_action("launch_app", {"app_name": "NOTEPAD.EXE"})
    assert not engine.validate_action("launch_app", {"app_name": "calc.exe"})


@pytest.mark.parametrize(
    "policy_name",
    ["max_cpu_percent", "max_ram_mb", "idle_timeout_minutes"],
)
def test_unenforced_resource_policies_are_rejected(policy_name):
    engine = PolicyEngine()

    with pytest.raises(ValueError, match="not enforced"):
        engine.update_policies({policy_name: 50})


def test_invalid_app_policy_values_are_rejected():
    engine = PolicyEngine()

    with pytest.raises(ValueError, match="non-empty strings"):
        engine.update_policies({"blocked_apps": ["calc.exe", ""]})


def test_unknown_actions_fail_closed():
    engine = PolicyEngine()

    assert not engine.validate_action("execute_shell", {"command": "id"})


def test_missing_app_name_fails_closed():
    engine = PolicyEngine()

    assert not engine.validate_action("launch_app", {})
