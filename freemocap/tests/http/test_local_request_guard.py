import pytest
from fastapi import FastAPI, WebSocket
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from freemocap.api.middleware.cors import API_TOKEN_ENV_VAR, cors


def make_client(monkeypatch, token: str | None) -> TestClient:
    if token is None:
        monkeypatch.delenv(API_TOKEN_ENV_VAR, raising=False)
    else:
        monkeypatch.setenv(API_TOKEN_ENV_VAR, token)
    app = FastAPI()
    cors(app)

    @app.post("/ping")
    def ping() -> dict:
        return {"ok": True}

    @app.websocket("/ws")
    async def ws(websocket: WebSocket) -> None:
        await websocket.accept()
        await websocket.send_text("hi")
        await websocket.close()

    return TestClient(app)


@pytest.mark.parametrize(
    "headers, status",
    [
        ({}, 200),
        ({"Origin": "http://localhost:5173"}, 200),
        ({"Origin": "http://127.0.0.1:53117"}, 200),
        ({"Origin": "https://evil.example"}, 403),
        ({"Origin": "null"}, 403),
        ({"Origin": "http://localhost.evil.example"}, 403),
        ({"Sec-Fetch-Site": "cross-site"}, 403),
        ({"Sec-Fetch-Site": "none"}, 200),
        ({"Sec-Fetch-Site": "same-site"}, 200),
    ],
)
def test_without_token_only_local_origins(monkeypatch, headers, status):
    assert (
        make_client(monkeypatch, None).post("/ping", headers=headers).status_code
        == status
    )


@pytest.mark.parametrize(
    "headers, status",
    [
        ({}, 403),
        ({"Origin": "http://localhost:5173"}, 403),
        ({"X-Freemocap-Token": "wrong"}, 403),
        ({"X-Freemocap-Token": "secret", "Origin": "null"}, 200),
    ],
)
def test_with_token_requires_it(monkeypatch, headers, status):
    assert (
        make_client(monkeypatch, "secret").post("/ping", headers=headers).status_code
        == status
    )


def test_preflight_passes_without_token(monkeypatch):
    response = make_client(monkeypatch, "secret").options(
        "/ping",
        headers={"Origin": "null", "Access-Control-Request-Method": "POST"},
    )
    assert response.status_code == 200


def test_websocket_guarded(monkeypatch):
    client = make_client(monkeypatch, "secret")
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            "/ws", headers={"Origin": "https://evil.example"}
        ):
            pass
    with client.websocket_connect("/ws", headers={"X-Freemocap-Token": "secret"}) as ws:
        assert ws.receive_text() == "hi"
