import pytest
from fastapi.testclient import TestClient

from app.core.signature import MAX_REMEMBERED, WINDOW_MS, SignatureVerifier, sign
from tests.conftest import KEY, PREVIOUS, REQUEST_ID, SKELETON_PATH, signed, skeleton_body


def refused(client: TestClient, headers: dict[str, str], body: bytes, path: str = SKELETON_PATH) -> None:
    response = client.post(path, content=body, headers=headers)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHENTICATED"
    assert response.json()["meta"]["request_id"] == response.headers["x-request-id"]


@pytest.mark.parametrize("key", [KEY, PREVIOUS])
def test_current_and_previous_keys_are_accepted(client: TestClient, key: str) -> None:
    body = skeleton_body(resume_from_index=3)
    response = client.post(SKELETON_PATH, content=body, headers=signed(SKELETON_PATH, body, key=key))
    assert response.status_code == 200


def test_unknown_key_is_refused(client: TestClient) -> None:
    body = skeleton_body()
    refused(client, signed(SKELETON_PATH, body, key="x" * 40), body)


@pytest.mark.parametrize("age_ms", [WINDOW_MS + 2000, -(WINDOW_MS + 5000)])
def test_old_and_future_timestamps_are_refused(client: TestClient, age_ms: int) -> None:
    body = skeleton_body()
    refused(client, signed(SKELETON_PATH, body, age_ms=age_ms), body)


def test_changed_body_is_refused(client: TestClient) -> None:
    refused(client, signed(SKELETON_PATH, skeleton_body()), skeleton_body(pace="slow"))


def test_signature_for_another_path_method_or_query_is_refused(client: TestClient) -> None:
    body = skeleton_body()
    refused(client, signed("/internal/v1/evaluate", body), body)
    refused(client, signed(SKELETON_PATH, body, method="DELETE"), body)
    refused(client, signed(SKELETON_PATH, body), body, path=SKELETON_PATH + "?debug=1")


@pytest.mark.parametrize("missing", ["x-tarq-timestamp", "x-tarq-signature"])
def test_missing_headers_are_refused(client: TestClient, missing: str) -> None:
    body = skeleton_body()
    headers = signed(SKELETON_PATH, body)
    del headers[missing]
    refused(client, headers, body)


def test_malformed_signature_is_refused(client: TestClient) -> None:
    body = skeleton_body()
    refused(client, {**signed(SKELETON_PATH, body), "x-tarq-signature": "v0=abc"}, body)


def test_same_request_twice_is_refused_the_second_time(client: TestClient) -> None:
    body = skeleton_body(resume_from_index=3)
    headers = signed(SKELETON_PATH, body)
    assert client.post(SKELETON_PATH, content=body, headers=headers).status_code == 200
    refused(client, headers, body)


def test_unsigned_request_learns_nothing_about_routes(client: TestClient) -> None:
    assert client.get("/no-such-route").status_code == 401


def test_liveness_is_open_and_readiness_is_not(client: TestClient) -> None:
    assert client.get("/health/live").json() == {"status": "ok"}
    assert client.get("/health/ready").status_code == 401


def test_memory_of_signatures_is_bounded_and_expires() -> None:
    now = 1_798_365_600_000
    verifier = SignatureVerifier([KEY.encode()], now_ms=lambda: now)

    def check() -> str | None:
        stamp = str(now)
        signature = sign(KEY.encode(), "POST", "/x", stamp, b"")
        return verifier.check(method="POST", path="/x", timestamp=stamp, signature=signature, body=b"")

    assert check() is None
    assert check() == "replayed"
    now += WINDOW_MS + 1
    assert check() is None
    assert len(verifier._seen) == 1
    assert MAX_REMEMBERED < 1_000_000


def test_vector_shared_with_node() -> None:
    """services/api/test/signature.test.js expects the same value, so both canonical strings are equal."""
    body = b'{"a":"\xe0\xa4\xa8"}'
    assert (
        sign(b"k" * 32, "post", "/internal/v1/evaluate", "1798365600000", body)
        == "v1=7956461ab65c0fc18b5d6b782961ed002d0d07b67a2eeaa4a7fb128d839dd9ce"
    )


def test_request_id_is_kept_or_replaced(client: TestClient) -> None:
    good = client.get("/health/live", headers={"x-request-id": REQUEST_ID})
    assert good.headers["x-request-id"] == REQUEST_ID
    bad = client.get("/health/live", headers={"x-request-id": "evil value"})
    assert bad.headers["x-request-id"].startswith("req_")
