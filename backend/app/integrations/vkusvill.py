"""Client of the official Vkusvill MCP server (sprint 5, task 5).

The server speaks JSON-RPC 2.0 over HTTP at ``https://mcp.vkusvill.ru/mcp`` and needs
``MCP-Protocol-Version`` on every call; it is stateless, so no session is opened.  The
public tools used here — product search and cart link — work without user authorization; the
personalized tools (order history, personal discounts, availability by address) would
need it and are out of scope.

Only ``urllib`` is used: the project has no HTTP client dependency, and the module stays
small enough to keep the integration behind one seam (``opener``), which is what the
tests replace to stay offline.
"""

from __future__ import annotations

import json
import logging
import threading
import time
import urllib.error
import urllib.request
from typing import Callable, Sequence

from ..ports import CatalogError

logger = logging.getLogger(__name__)

PROTOCOL_VERSION = "2024-11-05"
MAX_PRODUCTS_PER_CART = 100
SEARCH_CACHE_TTL_SECONDS = 600

Opener = Callable[..., object]


class VkusvillError(CatalogError):
    """The MCP server answered with an error or with something that is not JSON."""


# A search of the same product is repeated for every cart the user builds: the cache
# keeps the 60 requests/minute limit of the service out of the critical path.
_CACHE: dict[tuple[str, int], tuple[float, list[dict]]] = {}
_CACHE_LOCK = threading.Lock()


def _cached(query: str, limit: int) -> list[dict] | None:
    key = (query.strip().lower(), limit)
    with _CACHE_LOCK:
        entry = _CACHE.get(key)
    if entry is None:
        return None
    stored_at, items = entry
    if time.monotonic() - stored_at > SEARCH_CACHE_TTL_SECONDS:
        return None
    return items


def _remember(query: str, limit: int, items: list[dict]) -> list[dict]:
    key = (query.strip().lower(), limit)
    with _CACHE_LOCK:
        _CACHE[key] = (time.monotonic(), items)
    return items


def clear_cache() -> None:
    """Drop the search cache (tests and manual runs)."""
    with _CACHE_LOCK:
        _CACHE.clear()


class VkusvillClient:
    """Minimal MCP client: ``products_search`` and ``cart_link_create`` only."""

    def __init__(
        self,
        url: str,
        *,
        timeout: int = 10,
        opener: Opener | None = None,
    ) -> None:
        self._url = url
        self._timeout = max(1, timeout)
        self._opener = opener or urllib.request.urlopen

    def _call(self, tool: str, arguments: dict) -> dict:
        """Call one MCP tool and return the JSON decoded from its text content."""
        payload = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": tool, "arguments": arguments},
        }
        request = urllib.request.Request(
            self._url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json, text/event-stream",
                "MCP-Protocol-Version": PROTOCOL_VERSION,
            },
            method="POST",
        )
        try:
            response = self._opener(request, timeout=self._timeout)
            raw = response.read().decode("utf-8")
        except (urllib.error.URLError, OSError, TimeoutError) as exc:
            raise VkusvillError(f"MCP request failed: {exc}") from exc

        try:
            body = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise VkusvillError("MCP answered with a non-JSON body") from exc

        if body.get("error"):
            message = body["error"].get("message") if isinstance(body["error"], dict) else body
            raise VkusvillError(f"MCP error: {message}")

        content = body.get("result", {}).get("content") or []
        texts = [str(item.get("text", "")) for item in content if item.get("type") == "text"]
        if not texts:
            raise VkusvillError("MCP answered without a text content")
        try:
            decoded = json.loads("\n".join(texts))
        except json.JSONDecodeError as exc:
            raise VkusvillError("MCP text content is not JSON") from exc
        if not isinstance(decoded, dict):
            raise VkusvillError("MCP answer has an unexpected shape")
        return decoded

    @staticmethod
    def _items(decoded: dict) -> list[dict]:
        data = decoded.get("data")
        if isinstance(data, dict) and isinstance(data.get("items"), list):
            return [item for item in data["items"] if isinstance(item, dict)]
        return []

    def search(self, query: str, limit: int = 3) -> list[dict]:
        """Return up to ``limit`` products of a text query (clamped to 1..10)."""
        cached = _cached(query, limit)
        if cached is not None:
            return cached
        decoded = self._call(
            "vkusvill_products_search",
            {"q": query, "page": 1, "limit": max(1, min(10, limit)), "sort": "popularity"},
        )
        return _remember(query, limit, self._items(decoded))

    def cart_link(self, products: Sequence[dict]) -> str:
        """Create a shareable cart link from ``[{"id": int, "q": float}, ...]``.

        The server accepts 1..100 products; a product without an id or with a
        non-positive quantity is dropped before the request, so a partial match cannot
        break the whole cart.
        """
        normalized = [
            {"id": int(item["id"]), "q": float(item["q"])}
            for item in products
            if item.get("id") and float(item.get("q", 0)) > 0
        ]
        if not normalized:
            raise VkusvillError("No products to put into the cart")
        decoded = self._call(
            "vkusvill_cart_link_create",
            {"products": normalized[:MAX_PRODUCTS_PER_CART]},
        )
        data = decoded.get("data")
        link = data.get("link") if isinstance(data, dict) else None
        if not isinstance(link, str) or not link:
            raise VkusvillError("MCP answered without a cart link")
        return link
