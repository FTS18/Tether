import asyncio
import logging
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class BroadcastHub:
    """Tracks active WebSocket subscribers and broadcasts JSON snapshots safely."""

    def __init__(self) -> None:
        self._hosts: set[WebSocket] = set()
        self._clients: dict[str, WebSocket] = {}
        self._lock = asyncio.Lock()

    async def register_host(self, ws: WebSocket) -> None:
        async with self._lock:
            self._hosts.add(ws)

    async def unregister_host(self, ws: WebSocket) -> None:
        async with self._lock:
            self._hosts.discard(ws)

    async def register_client(self, client_id: str, ws: WebSocket) -> WebSocket | None:
        async with self._lock:
            previous = self._clients.get(client_id)
            self._clients[client_id] = ws
            return previous

    async def unregister_client(self, client_id: str, ws: WebSocket) -> None:
        async with self._lock:
            if self._clients.get(client_id) is ws:
                del self._clients[client_id]

    def has_clients(self) -> bool:
        return bool(self._clients)

    async def broadcast_hosts(self, payload: dict[str, Any]) -> None:
        async with self._lock:
            targets = list(self._hosts)
        stale: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(payload)
            except Exception as exc:
                logger.debug("Removing stale host WS: %s", exc)
                stale.append(ws)
        if stale:
            async with self._lock:
                for ws in stale:
                    self._hosts.discard(ws)

    async def broadcast_clients(self, payload: dict[str, Any]) -> None:
        async with self._lock:
            targets = list(self._clients.items())
        stale_ids: list[str] = []
        for client_id, ws in targets:
            try:
                await ws.send_json(payload)
            except Exception as exc:
                logger.debug("Removing stale client WS %s: %s", client_id, exc)
                stale_ids.append(client_id)
        if stale_ids:
            async with self._lock:
                for client_id in stale_ids:
                    self._clients.pop(client_id, None)

    async def send_to_client(self, client_id: str, payload: dict[str, Any]) -> None:
        async with self._lock:
            ws = self._clients.get(client_id)
        if ws is None:
            return
        try:
            await ws.send_json(payload)
        except Exception as exc:
            logger.debug("Failed sending to client %s: %s", client_id, exc)
