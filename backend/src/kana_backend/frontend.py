"""Serving the built frontend (Vite `dist/`) from the API process, same origin as /api."""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

IMMUTABLE = "public, max-age=31536000, immutable"  # Vite hashes the names under assets/
NO_CACHE = "no-cache"


def mount_frontend(app: FastAPI, dist: Path) -> None:
    """Serve files from `dist`; any other non-API GET path gets index.html (SPA routes)."""
    dist = dist.resolve()
    index = dist / "index.html"
    if not index.is_file():
        raise RuntimeError(f"KANA_FRONTEND_DIST has no index.html: {dist}")

    @app.get("/{path:path}", include_in_schema=False)
    def serve(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404)  # unknown API routes stay JSON 404
        candidate = (dist / path).resolve()
        if path and candidate.is_relative_to(dist) and candidate.is_file():
            headers = {"Cache-Control": IMMUTABLE} if path.startswith("assets/") else {}
            return FileResponse(candidate, headers=headers)
        if path.startswith("assets/"):
            raise HTTPException(status_code=404)  # a missing asset must not become index.html
        return FileResponse(index, headers={"Cache-Control": NO_CACHE})
