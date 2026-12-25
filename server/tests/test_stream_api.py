from fastapi.testclient import TestClient


def test_stream_status_endpoint_and_host_snapshot(client: TestClient) -> None:
    status_resp = client.get("/api/stream/status")
    assert status_resp.status_code == 200
    body = status_resp.json()
    assert "enabled" in body
    assert "available" in body
    assert body["running"] is False
    assert body["viewers"] == 0

    host_resp = client.get("/api/host/state")
    assert host_resp.status_code == 200
    assert "stream" in host_resp.json()
