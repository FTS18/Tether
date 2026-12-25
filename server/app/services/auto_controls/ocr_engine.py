import asyncio
import base64
import json
import logging
import os
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from app.config import Settings

logger = logging.getLogger(__name__)

_WIN_OCR_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ImagePath = $env:TETHER_OCR_IMAGE
if (-not $ImagePath) { throw 'TETHER_OCR_IMAGE not set' }
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$sf = "Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime"
$bd = "Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging," +
    " ContentType = WindowsRuntime"
$oe = "Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime"
$null = [Type]::GetType($sf), [Type]::GetType($bd), [Type]::GetType($oe)

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await-Op($op, $type) {
    $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    $t.Wait(-1) | Out-Null
    return $t.Result
}

$sfT = [Windows.Storage.StorageFile]
$stT = [Windows.Storage.Streams.IRandomAccessStream]
$bdT = [Windows.Graphics.Imaging.BitmapDecoder]
$sbT = [Windows.Graphics.Imaging.SoftwareBitmap]
$file = Await-Op ($sfT::GetFileFromPathAsync($ImagePath)) $sfT
$stream = Await-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) $stT
$decoder = Await-Op ($bdT::CreateAsync($stream)) $bdT
$bitmap = Await-Op ($decoder.GetSoftwareBitmapAsync()) $sbT
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) {
    $lang = New-Object Windows.Globalization.Language('en-US')
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
}
$result = Await-Op ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$lines = @()
foreach ($line in $result.Lines) {
    $lines += $line.Text
}
$stream.Dispose()
ConvertTo-Json -InputObject $lines -Compress
"""

_VISION_PROMPT = (
    "Extract game controller mappings shown in this screenshot. "
    "Return JSON only with keys: buttonHints (keys: south, east, west, north, lb, rb, lt, rt, "
    "back, start, guide, ls, rs, dpad, leftStick, rightStick) and tips (array of concise "
    "'BTN: Action' strings, max 10)."
)


@dataclass
class OcrResult:
    provider: str
    lines: list[str]
    structured: dict[str, Any] | None = None
    error: str | None = None


def _run_windows_ocr_sync(image_path: Path) -> OcrResult:
    if sys.platform != "win32":
        return OcrResult(provider="none", lines=[], error="Windows OCR unavailable on this OS.")

    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    env = os.environ.copy()
    env["TETHER_OCR_IMAGE"] = str(image_path)
    try:
        proc = subprocess.run(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                _WIN_OCR_SCRIPT,
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=10.0,
            creationflags=creation_flags,
            env=env,
            check=False,
        )
    except Exception as exc:
        return OcrResult(provider="windows_ocr", lines=[], error=f"OCR process failed: {exc}")

    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()[:180]
        return OcrResult(provider="windows_ocr", lines=[], error=err or "Windows OCR failed.")

    raw = proc.stdout.strip()
    if not raw:
        return OcrResult(provider="windows_ocr", lines=[])

    try:
        parsed = json.loads(raw, strict=False)
        if isinstance(parsed, str):
            item = parsed.strip()
            return OcrResult(provider="windows_ocr", lines=[item] if item else [])
        if isinstance(parsed, list):
            return OcrResult(
                provider="windows_ocr",
                lines=[str(item).strip() for item in parsed if str(item).strip()],
            )
    except json.JSONDecodeError:
        return OcrResult(
            provider="windows_ocr",
            lines=[line.strip() for line in raw.splitlines() if line.strip()],
        )
    return OcrResult(provider="windows_ocr", lines=[])


async def _run_vision_api(image_path: Path, settings: Settings) -> OcrResult | None:
    provider = settings.vision_api_provider
    if provider == "none":
        return None
    img_b64 = base64.b64encode(image_path.read_bytes()).decode("ascii")

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            if provider == "gemini" and settings.tether_gemini_api_key:
                url = (
                    "https://generativelanguage.googleapis.com/v1beta/models/"
                    f"gemini-2.0-flash:generateContent?key={settings.tether_gemini_api_key}"
                )
                payload = {
                    "contents": [
                        {
                            "parts": [
                                {"text": _VISION_PROMPT},
                                {"inlineData": {"mimeType": "image/png", "data": img_b64}},
                            ]
                        }
                    ],
                    "generationConfig": {"responseMimeType": "application/json"},
                }
                resp = await client.post(url, json=payload)
                resp.raise_for_status()
                text = (
                    resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                )
                return OcrResult(provider="gemini_vision", lines=[], structured=json.loads(text))

            if provider == "openai" and settings.tether_openai_api_key:
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {settings.tether_openai_api_key}"},
                    json={
                        "model": "gpt-4o-mini",
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {
                                "role": "user",
                                "content": [
                                    {"type": "text", "text": _VISION_PROMPT},
                                    {
                                        "type": "image_url",
                                        "image_url": {"url": f"data:image/png;base64,{img_b64}"},
                                    },
                                ],
                            }
                        ],
                    },
                )
                resp.raise_for_status()
                text = resp.json()["choices"][0]["message"]["content"]
                return OcrResult(provider="openai_vision", lines=[], structured=json.loads(text))

            if provider == "ollama":
                url = f"{settings.tether_ollama_url.rstrip('/')}/api/generate"
                resp = await client.post(
                    url,
                    json={
                        "model": settings.tether_ollama_model,
                        "prompt": _VISION_PROMPT,
                        "images": [img_b64],
                        "format": "json",
                        "stream": False,
                    },
                )
                resp.raise_for_status()
                text = resp.json().get("response", "{}")
                return OcrResult(provider="ollama_vision", lines=[], structured=json.loads(text))
    except Exception as exc:
        logger.warning("Vision API (%s) failed, falling back to Windows OCR: %s", provider, exc)
    return None


def describe_ocr_provider(settings: Settings) -> str:
    if settings.vision_api_provider == "gemini" and settings.tether_gemini_api_key:
        return "gemini_vision"
    if settings.vision_api_provider == "openai" and settings.tether_openai_api_key:
        return "openai_vision"
    if settings.vision_api_provider == "ollama":
        return "ollama_vision"
    return "windows_ocr" if sys.platform == "win32" else "none"


async def analyze_image(
    image_path: Path,
    settings: Settings,
    allow_vision: bool = True,
) -> OcrResult:
    if allow_vision:
        vision = await _run_vision_api(image_path, settings)
        if vision is not None:
            return vision
    return await asyncio.to_thread(_run_windows_ocr_sync, image_path)
