"""Build the self-contained Crucible Python Engine (PyInstaller --onedir).

Outputs: desktop/build-python/dist/crucible-engine/crucible-engine.exe
Includes numpy, matplotlib (+ DejaVuSans TTF fonts), reportlab, Pillow,
and all canonical engine entry modules + helper modules
(`crucible_common`, `crucible_journey`, `crucible_bayesian`) from server/engine/.
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESKTOP_DIR = ROOT / "desktop"
BUILD_ROOT = DESKTOP_DIR / "build-python"
ENGINE_DIR = ROOT / "server" / "engine"
RUNNER = DESKTOP_DIR / "engine_runner.py"


def main() -> int:
    if BUILD_ROOT.exists():
        shutil.rmtree(BUILD_ROOT)
    BUILD_ROOT.mkdir(parents=True, exist_ok=True)

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--console",
        "--name",
        "crucible-engine",
        "--distpath",
        str(BUILD_ROOT / "dist"),
        "--workpath",
        str(BUILD_ROOT / "work"),
        "--specpath",
        str(BUILD_ROOT),
        "--paths",
        str(ENGINE_DIR),
        # Hidden imports for canonical engine entry + helper modules (crucible_common, crucible_journey, crucible_bayesian) + matplotlib/reportlab internals
        "--hidden-import",
        "crucible_simulate",
        "--hidden-import",
        "crucible_audit",
        "--hidden-import",
        "crucible_charts",
        "--hidden-import",
        "crucible_pdf",
        "--hidden-import",
        "crucible_common",
        "--hidden-import",
        "crucible_journey",
        "--hidden-import",
        "crucible_bayesian",
        "--hidden-import",
        "matplotlib.backends.backend_agg",
        "--hidden-import",
        "reportlab.graphics.barcode",
        "--hidden-import",
        "PIL._tkinter_finder",
        # Collect matplotlib font/mpl-data assets (required for DejaVuSans.ttf in crucible_pdf.py)
        "--collect-data",
        "matplotlib",
        "--collect-data",
        "reportlab",
        # Exclude unused heavy GUI/test toolkits to keep the portable .exe lean
        "--exclude-module",
        "tkinter",
        "--exclude-module",
        "_tkinter",
        "--exclude-module",
        "PyQt5",
        "--exclude-module",
        "PyQt6",
        "--exclude-module",
        "PySide2",
        "--exclude-module",
        "PySide6",
        "--exclude-module",
        "wx",
        "--exclude-module",
        "IPython",
        "--exclude-module",
        "jupyter",
        "--exclude-module",
        "scipy",
        "--exclude-module",
        "pandas",
        "--exclude-module",
        "openai",
        "--exclude-module",
        "pydantic",
        "--exclude-module",
        "httpx",
        "--exclude-module",
        "httpcore",
        "--exclude-module",
        "anyio",
        str(RUNNER),
    ]

    print("[build_python_engine] Running PyInstaller...")
    res = subprocess.run(cmd, cwd=str(ROOT))
    if res.returncode != 0:
        return res.returncode

    exe_path = BUILD_ROOT / "dist" / "crucible-engine" / "crucible-engine.exe"
    if not exe_path.exists():
        print(f"ERROR: Expected {exe_path} not found", file=sys.stderr)
        return 1

    # Smoke test --version
    ver = subprocess.run([str(exe_path), "--version"], capture_output=True, text=True)
    print(f"[build_python_engine] Smoke test: {ver.stdout.strip()} (exit={ver.returncode})")
    return ver.returncode


if __name__ == "__main__":
    raise SystemExit(main())
