import os
import subprocess
import winreg
from typing import List, Dict, Any

class ApplicationManager:
    @staticmethod
    def list_installed_applications() -> List[Dict[str, Any]]:
        apps = []
        reg_paths = [
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ]

        for path in reg_paths:
            try:
                with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, path) as key:
                    for i in range(winreg.QueryInfoKey(key)[0]):
                        try:
                            subkey_name = winreg.EnumKey(key, i)
                            with winreg.OpenKey(key, subkey_name) as subkey:
                                display_name, _ = winreg.QueryValueEx(subkey, "DisplayName")
                                try:
                                    display_icon, _ = winreg.QueryValueEx(subkey, "DisplayIcon")
                                except FileNotFoundError:
                                    display_icon = ""
                                try:
                                    install_location, _ = winreg.QueryValueEx(subkey, "InstallLocation")
                                except FileNotFoundError:
                                    install_location = ""
                                apps.append({
                                    "name": display_name,
                                    "path": install_location,
                                    "icon": display_icon,
                                })
                        except OSError:
                            continue
            except OSError:
                continue
        return apps

    @staticmethod
    def launch_application(executable_path: str) -> bool:
        if not isinstance(executable_path, str) or not executable_path.strip():
            return False
        candidate = os.path.realpath(os.path.expandvars(executable_path.strip()))
        if not os.path.isabs(candidate) or not os.path.isfile(candidate):
            return False
        if os.path.splitext(candidate)[1].lower() != ".exe":
            return False
        try:
            subprocess.Popen([candidate], shell=False, close_fds=True)
            return True
        except (OSError, ValueError):
            return False

    @staticmethod
    def terminate_application(executable_name: str) -> bool:
        if not isinstance(executable_name, str) or not executable_name.lower().endswith(".exe"):
            return False
        try:
            import psutil
            killed = False
            for proc in psutil.process_iter(['name']):
                if proc.info['name'] and proc.info['name'].casefold() == executable_name.casefold():
                    proc.kill()
                    killed = True
            return killed
        except (OSError, ValueError):
            return False

    @staticmethod
    def restart_application(executable_name: str, executable_path: str) -> bool:
        ApplicationManager.terminate_application(executable_name)
        return ApplicationManager.launch_application(executable_path)
