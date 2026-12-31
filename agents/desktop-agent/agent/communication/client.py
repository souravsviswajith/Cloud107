import asyncio
import json
import logging
import os
import sys
from urllib.parse import urlparse

import websockets

from agent.config.settings import settings
from agent.authentication.auth import AuthenticationManager
from agent.core.registry import CapabilityRegistry
from agent.applications.manager import ApplicationManager
from agent.windows.manager import WindowManager
from agent.clipboard.manager import ClipboardManager
from agent.screenshots.capture import ScreenshotService
from agent.security.validator import SecurityValidator
from agent.performance.monitor import PerformanceMonitor
from agent.files.transfer import FileTransferManager

logger = logging.getLogger(__name__)

class WebsocketClient:
    def __init__(self):
        self.auth = AuthenticationManager()
        self.registry = CapabilityRegistry()
        self.connection = None
        self.running = False

    async def connect(self):
        await self.auth.authenticate()
        parsed = urlparse(settings.WS_BACKEND_URL)
        local_hosts = {"localhost", "127.0.0.1", "::1"}
        if parsed.scheme != "wss" and not (parsed.scheme == "ws" and parsed.hostname in local_hosts):
            raise RuntimeError("Remote agent connections require WSS; plain WS is permitted only on loopback")
        if not settings.WORKSPACE_ID or "/" in settings.WORKSPACE_ID or "\\" in settings.WORKSPACE_ID:
            raise RuntimeError("WORKSPACE_ID is invalid")

        uri = f"{settings.WS_BACKEND_URL.rstrip('/')}/{settings.WORKSPACE_ID}"
        headers = {"Authorization": f"Bearer {self.auth.get_token()}"}
        logger.info("Connecting to authenticated agent endpoint %s", uri)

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
                        "type": "register",
                        "payload": self.registry.get_registration_payload(),
                    }))
                    perf_task = asyncio.create_task(self.report_performance())
                    try:
                        async for message in websocket:
                            await self.handle_message(message)
                    finally:
                        perf_task.cancel()
                        await asyncio.gather(perf_task, return_exceptions=True)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.error("Agent WebSocket connection failed: %s", type(exc).__name__)
                await asyncio.sleep(5)

    async def report_performance(self):
        while self.running:
            try:
                if self.connection:
                    metrics = PerformanceMonitor.get_metrics()
                    await self.connection.send(json.dumps({
                        "type": "performance_metrics",
                        "payload": metrics,
                    }))
            except Exception as exc:
                logger.warning("Performance report failed: %s", type(exc).__name__)
            await asyncio.sleep(settings.POLL_INTERVAL)

    async def handle_message(self, message: str):
        try:
            if not isinstance(message, str) or len(message.encode("utf-8")) > 1024 * 1024:
                return
            data = json.loads(message)
            if not isinstance(data, dict):
                return
            if not self.auth.verify_server_message(data):
                logger.warning("Rejected unsigned or invalidly signed server command")
                return
            cmd_type = data.get("type")
            payload = data.get("payload", {})
            if not isinstance(payload, dict) or not SecurityValidator.is_valid_command(cmd_type):
                return

            response = {"type": f"{cmd_type}_response", "success": True, "data": None}
            if cmd_type == "launch_application":
                response["success"] = ApplicationManager.launch_application(payload.get("path", ""))
            elif cmd_type == "kill_application":
                response["success"] = ApplicationManager.terminate_application(payload.get("name", ""))
            elif cmd_type == "read_clipboard":
                response["data"] = ClipboardManager.read()
            elif cmd_type == "write_clipboard":
                response["success"] = ClipboardManager.write(payload.get("text", ""))
            elif cmd_type == "screenshot":
                response["data"] = ScreenshotService.capture_desktop()
            elif cmd_type == "manage_window":
                response["success"] = WindowManager.manage_window(payload.get("window_id", ""), payload.get("action", ""))
            elif cmd_type == "upload_file":
                import base64
                encoded = payload.get("data", "")
                if not isinstance(encoded, str) or len(encoded) > 28 * 1024 * 1024:
                    response["success"] = False
                else:
                    file_data = base64.b64decode(encoded, validate=True)
                    response["success"] = FileTransferManager().upload(payload.get("path", ""), file_data)
            elif cmd_type == "download_file":
                import base64
                file_data = FileTransferManager().download(payload.get("path", ""))
                response["success"] = bool(file_data)
                if file_data:
                    response["data"] = base64.b64encode(file_data).decode("ascii")
            elif cmd_type == "shutdown_agent":
                response["success"] = True
                if self.connection:
                    await self.connection.send(json.dumps(response))
                self.stop()
                return
            elif cmd_type == "restart_agent":
                response["success"] = True
                if self.connection:
                    await self.connection.send(json.dumps(response))
                self.stop()
                os.execl(sys.executable, sys.executable, *sys.argv)
                return
            else:
                response["success"] = False
                response["error"] = "Unknown command"

            if self.connection:
                await self.connection.send(json.dumps(response))
        except (ValueError, TypeError, json.JSONDecodeError) as exc:
            logger.warning("Rejected invalid agent command: %s", type(exc).__name__)
        except Exception as exc:
            logger.error("Agent command failed: %s", type(exc).__name__)

    async def start(self):
        self.running = True
        await self.connect()

    def stop(self):
        self.running = False
        if self.connection:
            asyncio.create_task(self.connection.close())
