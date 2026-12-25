from fastapi.testclient import TestClient


def test_reserve_p1_pin_stream_config_and_audio_status(client: TestClient) -> None:
    audio = client.get("/api/audio/status")
    assert audio.status_code == 200
    assert "sampleRate" in audio.json()

    cfg = client.post("/api/stream/config", json={"preset": "720p60"})
    assert cfg.status_code == 200
    assert cfg.json()["stream"]["fps"] == 60
    assert cfg.json()["stream"]["width"] == 1280

    reserved = client.post("/api/slots/reserve-p1", json={"enabled": True})
    assert reserved.status_code == 200
    assert reserved.json()["slots"][0]["reserved"] is True

    pin_resp = client.post("/api/security/pin", json={"pin": "4321"})
    assert pin_resp.status_code == 200
    assert pin_resp.json()["pinEnabled"] is True

    with client.websocket_connect("/ws/controller") as ws:
        ws.send_json({"type": "join", "clientId": "pin-test-1", "label": "Phone"})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "pin_required"

        ws.send_json({"type": "join", "clientId": "pin-test-1", "label": "Phone", "pin": "4321"})
        joined = ws.receive_json()
        assert joined["type"] == "joined"
        assert joined["slot"] == 2
        assert joined["color"]

    unreserve = client.post("/api/slots/reserve-p1", json={"enabled": False})
    assert unreserve.status_code == 200
    assert unreserve.json()["slots"][0]["reserved"] is False

    clear_pin = client.post("/api/security/pin", json={"pin": ""})
    assert clear_pin.status_code == 200
    assert clear_pin.json()["pinEnabled"] is False
