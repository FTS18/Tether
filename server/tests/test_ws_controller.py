from fastapi.testclient import TestClient


def test_health_and_profiles_endpoints(client: TestClient) -> None:
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.headers.get("x-trace-id")
    assert health.json()["status"] == "ok"

    profiles = client.get("/api/profiles")
    assert profiles.status_code == 200
    ids = [p["id"] for p in profiles.json()["profiles"]]
    assert "xbox-standard" in ids
    assert "ds4-standard" in ids
    assert "wrestling-brawler" in ids


def test_binding_crud_and_active_profile_override(client: TestClient) -> None:
    created = client.post(
        "/api/bindings",
        json={"pattern": "mygame.exe", "profileId": "racing-pedals", "label": "My Game"},
    )
    assert created.status_code == 201
    binding_id = created.json()["binding"]["id"]

    override = client.post(
        "/api/profiles/active",
        json={"autoMode": False, "profileId": "ds4-standard", "controllerType": "ds4"},
    )
    assert override.status_code == 200
    assert override.json()["active"]["profile"]["id"] == "ds4-standard"
    assert override.json()["active"]["autoMode"] is False

    deleted = client.delete(f"/api/bindings/{binding_id}")
    assert deleted.status_code == 200


def test_ws_controller_join_input_and_switch_type(client: TestClient) -> None:
    with client.websocket_connect("/ws/controller") as ws:
        ws.send_json({"type": "join", "clientId": "test-phone-1", "label": "Phone 1"})
        joined = ws.receive_json()
        assert joined["type"] == "joined"
        assert joined["slot"] == 1

        ws.send_json(
            {
                "type": "input",
                "seq": 1,
                "state": {"buttons": ["south"], "lt": 0.0, "rt": 0.8},
            }
        )
        ws.send_json({"type": "ping", "ts": 12345.0})
        pong = ws.receive_json()
        assert pong == {"type": "pong", "ts": 12345.0}

        ws.send_json(
            {
                "type": "set_preferences",
                "controllerType": "ds4",
                "profileId": "ds4-standard",
                "followAuto": False,
            }
        )
        synced = ws.receive_json()
        assert synced["type"] == "profile_sync"
        assert synced["controllerType"] == "ds4"
        assert synced["profile"]["buttonLabels"]["south"] == "Cross"
