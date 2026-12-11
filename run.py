"""Press Run on this file to start the store and print its network addresses."""
from pathlib import Path
import shutil
import subprocess
import sys


def main():
    # Use the project folder even if the terminal is opened somewhere else.
    project = Path(__file__).resolve().parent
    node = shutil.which("node")
    if node is None:
        print("Node.js 24 or newer is required. Install it, then reopen your editor.", flush=True)
        return 1
    print("Starting Bits & Bytes. The website addresses will appear below.", flush=True)
    try:
        # Inherit the terminal so the server's IP address and errors are visible.
        return subprocess.call([node, str(project / "server.cjs")], cwd=project)
    except KeyboardInterrupt:
        print("\nStore stopped.", flush=True)
        return 130


if __name__ == "__main__":
    sys.exit(main())
