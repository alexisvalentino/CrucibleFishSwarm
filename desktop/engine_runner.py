"""CrucibleFishSwarm Bundled Python Engine Runner.

Drop-in replacement for `python.exe <scriptPath> [...args]` and
`python.exe -c <code> [...args]` invoked by `server/sandbox.ts` via `PYTHON_BIN`.

Dispatches the 4 canonical Crucible engine entry scripts (backed by shared
helper modules `crucible_common` and `crucible_journey`) to the frozen modules
compiled inside this executable, supports `-c` inline code (including the
sandbox AST policy check), and falls back to `runpy.run_path` for any other
script while keeping `cwd` and `sys.argv` identical to standard Python.
"""
from __future__ import annotations

import os
import runpy
import sys
from pathlib import Path


def _configure_stdio() -> None:
    os.environ.setdefault("MPLBACKEND", "Agg")
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    os.environ.setdefault("PYTHONUTF8", "1")
    for stream in (sys.stdout, sys.stderr):
        try:
            if hasattr(stream, "reconfigure"):
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def main() -> int:
    _configure_stdio()

    if len(sys.argv) < 2:
        sys.stderr.write("Usage: crucible-engine.exe [-c <code> | <script.py>] [args...]\n")
        return 2

    if sys.argv[1] in ("--version", "-V"):
        print(f"CrucibleEngine Python {sys.version.split()[0]}")
        return 0

    if sys.argv[1] == "-c":
        if len(sys.argv) < 3:
            sys.stderr.write("Argument expected for the -c option\n")
            return 2
        code = sys.argv[2]
        sys.argv = ["-c", *sys.argv[3:]]
        try:
            exec(compile(code, "<string>", "exec"), {"__name__": "__main__"})
        except SystemExit as exc:
            if exc.code is None:
                return 0
            if isinstance(exc.code, int):
                return exc.code
            sys.stderr.write(f"{exc.code}\n")
            return 1
        return 0

    script_path = sys.argv[1]
    script_name = Path(script_path).name.lower()

    # Shift argv so script sees identical sys.argv to `python <script> [args...]`
    sys.argv = sys.argv[1:]

    if script_name in ("simulate.py", "crucible_simulate.py"):
        import crucible_simulate  # type: ignore[import-not-found]
        crucible_simulate.main()
        return 0

    if script_name in ("audit_data.py", "crucible_audit.py"):
        import crucible_audit  # type: ignore[import-not-found]
        crucible_audit.main()
        return 0

    if script_name in ("generate_charts.py", "crucible_charts.py"):
        import crucible_charts  # type: ignore[import-not-found]
        crucible_charts.main()
        return 0

    if script_name in ("crucible_bayesian.py", "bayesian.py"):
        import crucible_bayesian  # type: ignore[import-not-found]
        crucible_bayesian.main()
        return 0

    if script_name in ("build_pdf.py", "crucible_pdf.py"):
        import crucible_pdf  # type: ignore[import-not-found]
        crucible_pdf.main()
        return 0

    # Generic fallback for any custom .py script executed inside the sandbox
    target = Path(script_path)
    if not target.exists():
        sys.stderr.write(f"Script not found: {script_path}\n")
        return 1
    runpy.run_path(str(target), run_name="__main__")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
