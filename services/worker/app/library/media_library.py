from __future__ import annotations

import math
import re
from collections import Counter
from pathlib import Path
from typing import Any

from ..automation.desktop_uia import probe_media_file
from ..db.studio_store import StudioStore

TOKEN_RE = re.compile(r"[a-z0-9_]+")


def _tokenize(text: str) -> Counter[str]:
    return Counter(TOKEN_RE.findall(text.lower()))


def _cosine_sim(a: Counter[str], b: Counter[str]) -> float:
    if not a or not b:
        return 0.0
    common = set(a.keys()) & set(b.keys())
    dot = sum(a[k] * b[k] for k in common)
    norm_a = math.sqrt(sum(v * v for v in a.values()))
    norm_b = math.sqrt(sum(v * v for v in b.values()))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (norm_a * norm_b)


class MediaLibraryService:
    """Indexed local media library + semantic/keyword search + editing preference memory."""

    def __init__(self, store: StudioStore) -> None:
        self.store = store

    def index_asset(
        self,
        file_path: Path,
        category: str,
        project_id: str | None = "proj_default",
        tags: list[str] | None = None,
        visual_description: str = "",
        audio_description: str = "",
        scene_suitability: str = "",
    ) -> dict[str, Any]:
        ext = file_path.suffix.lower().lstrip(".") or "bin"
        duration: float | None = None
        if ext in {"mp4", "mov", "mkv", "webm", "wav", "mp3", "m4a", "ogg", "flac"}:
            try:
                probe = probe_media_file(file_path)
                duration = probe.get("duration_seconds")
            except Exception:
                duration = None

        return self.store.add_library_item(
            project_id=project_id,
            filename=file_path.name,
            category=category,
            fmt=ext,
            duration_seconds=duration,
            tags=tags or [],
            visual_description=visual_description,
            audio_description=audio_description,
            scene_suitability=scene_suitability,
            storage_path=str(file_path),
        )

    def search(self, query: str, category: str | None = None, limit: int = 20) -> list[dict[str, Any]]:
        items = self.store.list_library_items(category=category)
        q_tokens = _tokenize(query)
        if not q_tokens:
            return items[:limit]

        scored: list[tuple[float, dict[str, Any]]] = []
        for item in items:
            doc_text = " ".join(
                [
                    item["filename"],
                    item["category"],
                    " ".join(item["tags"]),
                    item["visual_description"],
                    item["audio_description"],
                    item["scene_suitability"],
                ]
            )
            score = _cosine_sim(q_tokens, _tokenize(doc_text))
            if score > 0:
                scored.append((round(score, 4), {**item, "relevance_score": round(score, 4)}))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        return [pair[1] for pair in scored[:limit]]
