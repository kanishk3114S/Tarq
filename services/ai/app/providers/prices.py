"""What a call cost, from the prices on file (COST-03). An unknown price is None and never a guess."""

from functools import cache

from app.core.paths import PRODUCT_CONFIG_DIR
from app.core.product_config import load_checked

UNITS = {"audio_minute": 60_000, "1000_characters": 1000, "1000000_tokens": 1_000_000}


@cache
def _prices() -> dict[str, float]:
    """USD for one millisecond, character or token, by price key."""
    config = load_checked(PRODUCT_CONFIG_DIR / "prices.json", "config/prices")
    rates = {"USD": 1.0, "INR": 1 / config["inr_per_usd"]}
    return {
        item["key"]: item["amount"] * rates[item["currency"]] / UNITS[item["per"]]
        for item in config["items"]
        if item["per"] in UNITS
    }


def cost_usd(units: dict[str, int]) -> float | None:
    """Add up units by price key, for example ``{"llm.claude-sonnet-5-6.input": 1200}``."""
    prices = _prices()
    if any(key not in prices for key in units):
        return None
    return round(sum(prices[key] * count for key, count in units.items()), 8)
