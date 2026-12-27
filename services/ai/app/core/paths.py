"""Where the shared contracts and product configuration live."""

import os
from pathlib import Path

ROOT = Path(os.environ.get("TARQ_ROOT") or Path(__file__).resolve().parents[4])
CONTRACTS_DIR = ROOT / "packages" / "contracts"
PRODUCT_CONFIG_DIR = ROOT / "config"
