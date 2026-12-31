import logging
import os
from pathlib import Path

logger = logging.getLogger(__name__)
MAX_TRANSFER_BYTES = 20 * 1024 * 1024

class FileTransferManager:
    def __init__(self):
        user_profile = os.environ.get("USERPROFILE", str(Path.home()))
        self.workspace_dir = Path(user_profile, "CloudWorkspace").resolve()
        self.workspace_dir.mkdir(parents=True, exist_ok=True)

    def _resolve_workspace_path(self, remote_path: str) -> Path:
        if not isinstance(remote_path, str) or not remote_path or "\x00" in remote_path:
            raise ValueError("Invalid workspace path")
        supplied = Path(remote_path)
        if supplied.is_absolute() or supplied.drive or any(part == ".." for part in supplied.parts):
            raise ValueError("Workspace path must be relative and contained")

        resolved = (self.workspace_dir / supplied).resolve(strict=False)
        try:
            resolved.relative_to(self.workspace_dir)
        except ValueError as exc:
            raise ValueError("Workspace path escapes workspace root") from exc
        if resolved == self.workspace_dir:
            raise ValueError("Workspace path must identify a file")
        return resolved

    def upload(self, remote_path: str, file_data: bytes) -> bool:
        try:
            if not isinstance(file_data, bytes) or len(file_data) > MAX_TRANSFER_BYTES:
                raise ValueError("Upload exceeds the permitted size")
            local_path = self._resolve_workspace_path(remote_path)
            local_path.parent.mkdir(parents=True, exist_ok=True)
            # Re-resolve after creating parent directories to catch symlink escapes.
            local_path = self._resolve_workspace_path(remote_path)
            temporary_path = local_path.with_name(local_path.name + ".uploading")
            with open(temporary_path, "xb") as output:
                output.write(file_data)
            os.replace(temporary_path, local_path)
            return True
        except (OSError, ValueError) as exc:
            logger.warning("File upload rejected: %s", exc)
            return False

    def download(self, remote_path: str) -> bytes:
        try:
            local_path = self._resolve_workspace_path(remote_path)
            if not local_path.is_file() or local_path.stat().st_size > MAX_TRANSFER_BYTES:
                raise ValueError("File is missing or exceeds the permitted size")
            return local_path.read_bytes()
        except (OSError, ValueError) as exc:
            logger.warning("File download rejected: %s", exc)
            return b""
