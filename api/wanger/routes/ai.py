"""Provider-independent chat proxy. Any OpenAI-compatible endpoint works, including a free local Ollama."""

from datetime import timedelta
from typing import Any, Literal

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..deps import Conf, Db, Me, error
from ..models import AiRequest, now

router = APIRouter(prefix="/ai", tags=["ai"])


class Message(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(max_length=8000)


class ChatIn(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=40)


@router.post("/chat")
async def chat(body: ChatIn, db: Db, conf: Conf, me: Me) -> dict[str, Any]:
    if not conf.ai_base_url or not conf.ai_model:
        raise error(501, "not-available")
    since = now() - timedelta(days=1)
    n = db.scalar(select(func.count()).where(AiRequest.user_id == me.id, AiRequest.created_at > since)) or 0
    if n >= conf.ai_daily_limit:
        raise error(429, "rate-limited")
    row = AiRequest(
        user_id=me.id, model=conf.ai_model, prompt_chars=sum(len(m.content) for m in body.messages), ok=False
    )
    db.add(row)
    db.commit()
    key = conf.ai_api_key.get_secret_value()
    try:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.post(
                f"{conf.ai_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {key}"} if key else {},
                json={
                    "model": conf.ai_model,
                    "messages": [m.model_dump() for m in body.messages],
                    "max_tokens": 700,
                    "stream": False,
                },
            )
            r.raise_for_status()
            text = r.json()["choices"][0]["message"]["content"]
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError):
        raise error(502, "provider") from None
    row.ok = True
    db.commit()
    return {"choices": [{"message": {"role": "assistant", "content": str(text)}}]}
