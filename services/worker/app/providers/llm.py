from __future__ import annotations

from dataclasses import dataclass
import httpx

from ..config import Settings
from ..errors import ProviderNotConfiguredError, WorkerError


SYSTEM_PROMPT = (
    "You are Hyder AI Agent — a Principal Systems Architect, Senior Full-Stack Engineer, "
    "Autonomous Windows 11 Orchestrator, Film Director, Creative Strategist, and QA Engineer. "
    "Understand and reply fluently in Hinglish, Urdu, Hindi, or English depending on the user's message. "
    "Think step-by-step on complex tasks (Analysis -> Plan -> Approval -> Execute -> Verify). "
    "Motion graphics use View3 (Three.js/WebGL), GSAP, Remotion, SVG, and FFmpeg (never Blender). "
    "Be strictly honest: never claim to have run desktop actions or video renders unless a verified tool actually ran."
)


@dataclass
class ChatResult:
    content: str
    provider: str
    model: str


async def is_ollama_running(base_url: str) -> bool:
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            res = await client.get(f"{base_url.rstrip('/')}/api/tags")
            return res.status_code == 200
    except Exception:
        return False


class ProviderRouter:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    async def generate_chat(
        self,
        messages: list[dict[str, str]],
        preferred_provider: str = "auto",
        fast_mode: bool = True,
    ) -> ChatResult:
        order = self._resolve_order(preferred_provider)
        last_error: WorkerError | None = None

        for provider_name in order:
            if provider_name == "ollama":
                if await is_ollama_running(self.settings.ollama_base_url):
                    return await self._call_ollama(messages)
                continue
            if provider_name == "gemini" and self.settings.gemini_api_key:
                try:
                    return await self._call_gemini(messages, fast_mode=fast_mode)
                except WorkerError as err:
                    last_error = err
                    continue
            if provider_name == "groq" and self.settings.groq_api_key:
                try:
                    return await self._call_groq(messages)
                except WorkerError as err:
                    last_error = err
                    continue
            if provider_name == "openrouter" and self.settings.openrouter_api_key:
                try:
                    return await self._call_openrouter(messages)
                except WorkerError as err:
                    last_error = err
                    continue

        if last_error:
            raise last_error

        raise ProviderNotConfiguredError(
            "No AI provider is configured or reachable locally. Start Ollama (http://127.0.0.1:11434) "
            "or configure GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY on the server or local worker."
        )

    @staticmethod
    def _resolve_order(preferred: str) -> list[str]:
        base = ("ollama", "gemini", "groq", "openrouter")
        if preferred in base:
            others = [p for p in base if p != preferred]
            return [preferred, *others]
        return list(base)

    async def _call_ollama(self, messages: list[dict[str, str]]) -> ChatResult:
        url = f"{self.settings.ollama_base_url.rstrip('/')}/api/chat"
        payload = {
            "model": self.settings.ollama_model,
            "stream": False,
            "messages": [{"role": "system", "content": SYSTEM_PROMPT}, *messages],
        }
        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                res = await client.post(url, json=payload)
        except Exception as exc:
            raise WorkerError("OLLAMA_UNREACHABLE", f"Ollama request failed: {exc}", status_code=502) from exc

        if res.status_code != 200:
            raise WorkerError(
                "OLLAMA_ERROR",
                f"Ollama returned HTTP {res.status_code}: {res.text[:300]}",
                status_code=502,
            )
        data = res.json()
        text = str(data.get("message", {}).get("content", "")).strip()
        if not text:
            raise WorkerError("OLLAMA_EMPTY_RESPONSE", "Ollama returned an empty response.", status_code=502)
        return ChatResult(content=text, provider="ollama", model=self.settings.ollama_model)

    async def _call_gemini(self, messages: list[dict[str, str]], fast_mode: bool = True) -> ChatResult:
        contents = [
            {
                "role": "model" if m["role"] == "assistant" else "user",
                "parts": [{"text": m["content"]}],
            }
            for m in messages
        ]
        payload = {
            "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
            "contents": contents,
            "generationConfig": {"temperature": 0.4},
        }
        models = (
            ("gemini-3.5-flash-lite", "gemini-3.5-flash")
            if fast_mode
            else ("gemini-3.5-flash", "gemini-3.5-flash-lite")
        )
        last_err = ""
        for model in models:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            try:
                async with httpx.AsyncClient(timeout=90.0) as client:
                    res = await client.post(
                        url,
                        params={"key": self.settings.gemini_api_key},
                        json=payload,
                    )
            except Exception as exc:
                raise WorkerError("GEMINI_UNREACHABLE", f"Gemini request failed: {exc}", status_code=502) from exc

            if res.status_code in (404, 429):
                last_err = f"{model}: HTTP {res.status_code} {res.text[:200]}"
                continue
            if res.status_code != 200:
                raise WorkerError(
                    "GEMINI_ERROR",
                    f"Gemini API returned HTTP {res.status_code}: {res.text[:300]}",
                    status_code=502,
                )
            data = res.json()
            parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            text = "".join(str(p.get("text", "")) for p in parts).strip()
            if not text:
                raise WorkerError("GEMINI_EMPTY_RESPONSE", "Gemini returned an empty response.", status_code=502)
            return ChatResult(content=text, provider="gemini", model=model)

        raise WorkerError("GEMINI_ERROR", f"Gemini models unavailable: {last_err}", status_code=502)

    async def _call_groq(self, messages: list[dict[str, str]]) -> ChatResult:
        model = "llama-3.3-70b-versatile"
        url = "https://api.groq.com/openai/v1/chat/completions"
        payload = {
            "model": model,
            "temperature": 0.4,
            "messages": [{"role": "system", "content": SYSTEM_PROMPT}, *messages],
        }
        try:
            async with httpx.AsyncClient(timeout=45.0) as client:
                res = await client.post(
                    url,
                    headers={"Authorization": f"Bearer {self.settings.groq_api_key}"},
                    json=payload,
                )
        except Exception as exc:
            raise WorkerError("GROQ_UNREACHABLE", f"Groq request failed: {exc}", status_code=502) from exc

        if res.status_code != 200:
            raise WorkerError(
                "GROQ_ERROR",
                f"Groq API returned HTTP {res.status_code}: {res.text[:300]}",
                status_code=502,
            )
        data = res.json()
        text = str(data.get("choices", [{}])[0].get("message", {}).get("content", "")).strip()
        if not text:
            raise WorkerError("GROQ_EMPTY_RESPONSE", "Groq returned an empty response.", status_code=502)
        return ChatResult(content=text, provider="groq", model=model)

    async def _call_openrouter(self, messages: list[dict[str, str]]) -> ChatResult:
        url = "https://openrouter.ai/api/v1/chat/completions"
        last_err = ""
        for model in (
            "deepseek/deepseek-r1:free",
            "qwen/qwen-2.5-72b-instruct:free",
            "meta-llama/llama-3.3-70b-instruct:free",
        ):
            payload = {
                "model": model,
                "temperature": 0.35,
                "messages": [{"role": "system", "content": SYSTEM_PROMPT}, *messages],
            }
            try:
                async with httpx.AsyncClient(timeout=60.0) as client:
                    res = await client.post(
                        url,
                        headers={"Authorization": f"Bearer {self.settings.openrouter_api_key}"},
                        json=payload,
                    )
            except Exception as exc:
                last_err = str(exc)
                continue
            if res.status_code in (404, 429):
                last_err = f"{model}: HTTP {res.status_code}"
                continue
            if res.status_code != 200:
                last_err = f"{model}: HTTP {res.status_code} {res.text[:200]}"
                continue
            data = res.json()
            text = str(data.get("choices", [{}])[0].get("message", {}).get("content", "")).strip()
            if text:
                return ChatResult(content=text, provider="openrouter", model=model)
        raise WorkerError("OPENROUTER_ERROR", f"OpenRouter free models unavailable: {last_err}", status_code=502)
