import hmac
import os
import re

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Receive, Scope, Send

API_TOKEN_ENV_VAR = "FREEMOCAP_API_TOKEN"
API_TOKEN_HEADER = b"x-freemocap-token"
LOCAL_ORIGIN = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$")


class LocalRequestGuard:
    def __init__(self, app: ASGIApp, token: str | None) -> None:
        self.app = app
        self.token = token

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket") and not self._allowed(scope):
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
            else:
                await PlainTextResponse("Forbidden", status_code=403)(
                    scope, receive, send
                )
            return
        await self.app(scope, receive, send)

    def _allowed(self, scope: Scope) -> bool:
        headers = dict(scope["headers"])
        if (
            scope.get("method") == "OPTIONS"
            and b"access-control-request-method" in headers
        ):
            return True
        if self.token:
            return hmac.compare_digest(
                headers.get(API_TOKEN_HEADER, b""), self.token.encode()
            )
        origin = headers.get(b"origin")
        if origin is not None:
            return LOCAL_ORIGIN.match(origin.decode("latin-1")) is not None
        return headers.get(b"sec-fetch-site", b"none") in (
            b"none",
            b"same-origin",
            b"same-site",
        )


def cors(app: FastAPI) -> None:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(LocalRequestGuard, token=os.environ.get(API_TOKEN_ENV_VAR))
