import json
import logging
import re
import threading
import time
from pathlib import Path
from typing import Any

import httpx
from pydantic import BaseModel, ConfigDict, Field

from app.domain.profiles import ButtonHints, MacroCombo
from app.services.auto_controls.genre_classifier import is_likely_non_game
from app.services.auto_controls.prompt_parser import parse_controls_from_lines

logger = logging.getLogger(__name__)

_CACHE_FILENAME = "lookup_cache.json"
_NEGATIVE_TTL_SECONDS = 86_400.0
_BREAKER_THRESHOLD = 3
_BREAKER_COOLDOWN_SECONDS = 300.0


class LookupCacheEntry(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    process_name: str = Field(alias="processName")
    title: str = ""
    found: bool = False
    fetched_at: float = Field(alias="fetchedAt")
    source_url: str = Field(alias="sourceUrl", default="")
    button_hints: ButtonHints | None = Field(alias="buttonHints", default=None)
    tips: list[str] = Field(default_factory=list, max_length=10)
    pending_macros: list[MacroCombo] = Field(
        alias="pendingMacros",
        default_factory=list,
        max_length=8,
    )


def _clean_game_query(process_name: str, window_title: str) -> str:
    candidate = window_title.strip()
    if candidate and len(candidate) >= 3:
        candidate = re.sub(r"\s*[-|]\s*(dx11|dx12|vulkan|64-bit|x64).*$", "", candidate, flags=re.I)
        return candidate[:80]
    stem = Path(process_name).stem
    return re.sub(r"[_\-\s]*(x64|win64|shipping|retail|dx12|dx11)$", "", stem, flags=re.I).strip()


def _extract_wiki_control_lines(wikitext: str) -> list[str]:
    lines: list[str] = []
    for raw in wikitext.splitlines():
        clean = re.sub(r"\{\{[^{}]*\}\}", " ", raw)
        clean = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", clean)
        clean = re.sub(r"\[\[([^\]]+)\]\]", r"\1", clean)
        clean = re.sub(r"'{2,}", "", clean).strip(" *|")
        if clean:
            lines.append(clean)
    return lines


class AutoLookupCache:
    """One-time cached PCGamingWiki lookup with circuit breaker and negative TTL."""

    def __init__(self, data_dir: Path, timeout_seconds: float = 6.0) -> None:
        self._lock = threading.RLock()
        self._path = data_dir / _CACHE_FILENAME
        self._timeout = timeout_seconds
        self._entries: dict[str, LookupCacheEntry] = {}
        self._failures = 0
        self._breaker_until = 0.0
        self._load()

    def _load(self) -> None:
        if not self._path.is_file():
            return
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                for key, item in raw.items():
                    self._entries[key] = LookupCacheEntry.model_validate(item)
        except Exception as exc:
            logger.warning("Failed to parse %s: %s", self._path, exc)

    def _persist(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_suffix(".tmp")
        payload = {k: v.model_dump(by_alias=True) for k, v in self._entries.items()}
        tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        tmp.replace(self._path)

    def get(self, process_name: str) -> LookupCacheEntry | None:
        key = process_name.strip().lower()
        if not key:
            return None
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            if not entry.found and (time.time() - entry.fetched_at) > _NEGATIVE_TTL_SECONDS:
                return None
            return entry

    def should_lookup(self, process_name: str) -> bool:
        key = process_name.strip().lower()
        if not key or is_likely_non_game(key):
            return False
        if time.monotonic() < self._breaker_until:
            return False
        return self.get(key) is None

    def _record_entry(self, entry: LookupCacheEntry) -> None:
        with self._lock:
            self._entries[entry.process_name.strip().lower()] = entry
            self._persist()

    async def lookup_game(
        self,
        process_name: str,
        window_title: str,
        force: bool = False,
    ) -> LookupCacheEntry | None:
        key = process_name.strip().lower()
        if not key or is_likely_non_game(key):
            return None
        if not force:
            cached = self.get(key)
            if cached is not None:
                return cached
        if time.monotonic() < self._breaker_until:
            return None

        query = _clean_game_query(process_name, window_title)
        if len(query) < 2:
            return None

        params: dict[str, str | int] = {
            "action": "opensearch",
            "search": query,
            "limit": 1,
            "format": "json",
        }
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                search_resp = await client.get(
                    "https://www.pcgamingwiki.com/w/api.php",
                    params=params,
                )
                search_resp.raise_for_status()
                search_data: Any = search_resp.json()
                has_list = isinstance(search_data, list)
                titles = search_data[1] if has_list and len(search_data) > 1 else []
                urls = search_data[3] if has_list and len(search_data) > 3 else []
                if not titles:
                    miss = LookupCacheEntry(
                        process_name=process_name,
                        title=query,
                        found=False,
                        fetched_at=time.time(),
                    )
                    self._record_entry(miss)
                    return miss

                page_title = str(titles[0])
                page_url = str(urls[0]) if urls else ""
                parse_resp = await client.get(
                    "https://www.pcgamingwiki.com/w/api.php",
                    params={
                        "action": "parse",
                        "page": page_title,
                        "prop": "wikitext",
                        "format": "json",
                    },
                )
                parse_resp.raise_for_status()
                wikitext = str(
                    parse_resp.json().get("parse", {}).get("wikitext", {}).get("*", "")
                )
                lines = _extract_wiki_control_lines(wikitext)
                parsed = parse_controls_from_lines(lines)
                self._failures = 0
                entry = LookupCacheEntry(
                    process_name=process_name,
                    title=page_title,
                    found=parsed.matched_count >= 2 or bool(parsed.tips),
                    fetched_at=time.time(),
                    source_url=page_url,
                    button_hints=parsed.hints if parsed.matched_count > 0 else None,
                    tips=parsed.tips,
                    pending_macros=parsed.pending_macros,
                )
                self._record_entry(entry)
                return entry
        except Exception as exc:
            self._failures += 1
            if self._failures >= _BREAKER_THRESHOLD:
                self._breaker_until = time.monotonic() + _BREAKER_COOLDOWN_SECONDS
                logger.warning(
                    "Auto-lookup circuit breaker opened for %.0fs",
                    _BREAKER_COOLDOWN_SECONDS,
                )
            logger.debug("PCGamingWiki lookup failed for %s: %s", query, exc)
            return None

    def count(self) -> int:
        with self._lock:
            return len(self._entries)
