"""Build metadata populated by CI at build time.

During local development these remain at their default values. The CI workflow
(.github/workflows/build-installers-pyinstaller.yml) overwrites this file before
PyInstaller runs.
"""

# ── Build metadata ──
BUILD_GIT_SHA: str = "dev"
BUILD_GIT_SHA_SHORT: str = "dev"
BUILD_NUMBER: str = "local"
BUILD_TIMESTAMP: str = "unknown"
BUILD_TAG: str = "untagged"
