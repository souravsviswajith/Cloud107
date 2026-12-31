import asyncio
import json
import logging
from urllib.parse import urlparse

import websockets

from runtime.configuration.settings import settings
from runtime.authentication.auth import AuthenticationManager
from runtime.lifecycle.manager import LifecycleManager
from runtime.telemetry.service import TelemetryService
from runtime.plugins.manager import PluginManager
from runtime.policy.engine import PolicyEngine
from runtime.diagnostics.collector import DiagnosticsCollector

logger = logging.getLogger(__name__)

class RuntimeWebsocketClient:
    def __init__(self, lifecycle: LifecycleManager, plugins: PluginManager, policy: PolicyEngine):
        self.auth = AuthenticationManager()
        self.lifecycle = lifecycle
        self.plugins = plugins
        self.policy = policy
        self.connection = None
        self.running = False

    async def connect(self):
        await self.auth.authenticate()
        parsed = urlparse(settings.WS_BACKEND_URL)
        local_hosts = {"localhost", "127.0.0.1", "::1"}
        if parsed.scheme != "wss" and not (parsed.scheme == "ws" and parsed.hostname in local_hosts):
            raise RuntimeError("Remote runtime connections require WSS; plain WS is permitted only on loopback")
        if not settings.WORKSPACE_ID or "/" in settings.WORKSPACE_ID or "\\" in settings.WORKSPACE_ID:
            raise RuntimeError("WORKSPACE_ID is invalid")

        uri = f"{settings.WS_BACKEND_URL.rstrip('/')}/{settings.WORKSPACE_ID}"
        headers = {"Authorization": f"Bearer {self.auth.get_token()}"}
        logger.info("Connecting to authenticated runtime endpoint %s", uri)

        while self.running:
            try:
                async with websockets.connect(
                    uri,
                    additional_headers=headers,
                    open_timeout=10,
                    close_timeout=5,
                    max_size=1024 * 1024,
                ) as websocket:
                    self.connection = websocket
                    await websocket.send(json.dumps({
                        "type": "runtime_register",
                        "payload": {"version": "1.0.0"},
                    }))
                    telemetry_task = asyncio.create_task(self.report_telemetry())
                    try:
                        async for message in websocket:
                            await self.handle_message(message)
                    finally:
                        telemetry_task.cancel()
                        await asyncio.gather(telemetry_task, return_exceptions=True)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.error("Runtime WebSocket connection failed: %s", type(exc).__name__)
                await asyncio.sleep(5)

    async def report_telemetry(self):
        while self.running:
            try:
                if self.connection:
                    telemetry = TelemetryService.gather_telemetry(self.lifecycle.state.value)
                    await self.connection.send(json.dumps({
                        "type": "telemetry_report",
                        "payload": telemetry,
                    }))
            except Exception as exc:
                logger.warning("Runtime telemetry report failed: %s", type(exc).__name__)
            await asyncio.sleep(settings.TELEMETRY_INTERVAL)

    async def handle_message(self, message: str):
        try:
            if not isinstance(message, str) or len(message.encode("utf-8")) > 1024 * 1024:
                return
            data = json.loads(message)
            if not isinstance(data, dict):
                return
            if not self.auth.verify_server_message(data):
                logger.warning("Rejected unsigned or invalidly signed runtime command")
                return
            cmd_type = data.get("type")
            payload = data.get("payload", {})
            if not isinstance(payload, dict):
                return

            response = {"type": f"{cmd_type}_response", "success": True, "data": None}
            if cmd_type == "execute_lifecycle_hook":
                hook = payload.get("hook")
                if hook == "suspend":
                    await self.lifecycle.suspend()
                elif hook == "resume":
                    await self.lifecycle.resume()
                elif hook == "shutdown":
                    await self.lifecycle.shutdown()
                else:
                    response["success"] = False
                    response["error"] = "Unsupported lifecycle hook"
            elif cmd_type == "load_plugin":
                response["success"] = self.plugins.load_plugin(payload.get("name"), payload.get("config", {}))
            elif cmd_type == "unload_plugin":
                response["success"] = self.plugins.unload_plugin(payload.get("name"))
            elif cmd_type == "update_policy":
                self.policy.update_policies(payload.get("policies", {}))
            elif cmd_type == "get_diagnostics":
                response["data"] = DiagnosticsCollector.generate_report()
            else:
                response["success"] = False
                response["error"] = "Unknown command"

            if self.connection:
                await self.connection.send(json.dumps(response))
        except (ValueError, TypeError, json.JSONDecodeError) as exc:
            logger.warning("Rejected invalid runtime command: %s", type(exc).__name__)
        except Exception as exc:
            logger.error("Runtime command failed: %s", type(exc).__name__)

    async def start(self):
        self.running = True
        await self.lifecycle.startup()
        await self.connect()

    def stop(self):
        self.running = False
        if self.connection:
            asyncio.create_task(self.connection.close())
