"""System endpoints (``/``, ``/health``, ``/ready``) and the route table.

These are the first tests to run: they show that the application object itself
works, even when no database is available.
"""

from __future__ import annotations

from app import create_app
from app.config import Settings


def test_index_returns_the_greeting(client):
    """``GET /`` answers with the text promised by openapi.yaml."""
    response = client.get("/")
    assert response.status_code == 200
    assert response.get_data(as_text=True) == "Welcome to the recipe app!"


def test_health_is_ok_without_a_database(client):
    """``GET /health`` is a liveness probe: it must not touch the database."""
    response = client.get("/health")
    assert response.status_code == 200
    assert response.get_json() == {"status": "ok"}


def test_ready_reports_a_missing_database(client):
    """``GET /ready`` is a readiness probe: 503 means "do not send traffic yet"."""
    response = client.get("/ready")
    assert response.status_code == 503
    assert response.get_json() == {"status": "not_ready", "database": "unavailable"}


def test_ready_reports_a_healthy_database(db_client):
    response = db_client.get("/ready")
    assert response.status_code == 200
    assert response.get_json() == {"status": "ready", "database": "ok"}


def test_unknown_address_and_method_return_an_error_object(client):
    """Every failure is JSON ``{"error": "..."}`` (CONTRIBUTION.md §4)."""
    unknown = client.get("/no-such-endpoint")
    assert unknown.status_code == 404
    assert set(unknown.get_json()) == {"error"}

    wrong_method = client.delete("/login")
    assert wrong_method.status_code == 405
    assert set(wrong_method.get_json()) == {"error"}


def test_rate_limit_blocks_the_third_registration(db_app_factory):
    """``RATE_LIMIT_ENABLED`` turns the per-IP limiter on (CONTRIBUTION.md §3).

    The limit is counted per client key, so a different ``X-Forwarded-For`` (a proxy in
    front of the application) has its own window and is not blocked.
    """
    limited = db_app_factory(
        RATE_LIMIT_ENABLED="true",
        RATE_LIMIT_MAX_REQUESTS="2",
        TRUST_PROXY_HEADERS="true",
    )
    client = limited.test_client()

    def register(number: int, headers: dict | None = None):
        return client.post(
            "/register",
            json={
                "username": f"limited{number}",
                "email": f"limited{number}@example.com",
                "password": "sup3r-secret-password",
            },
            headers=headers or {},
        )

    assert register(1).status_code == 201
    assert register(2).status_code == 201
    blocked = register(3)
    assert blocked.status_code == 429
    assert set(blocked.get_json()) == {"error"}

    forwarded = {"X-Forwarded-For": "10.0.0.7, 172.16.0.1"}
    assert register(4, forwarded).status_code == 201


def test_rate_limit_covers_the_legacy_recipe_endpoint(db_app_factory):
    """The public POST /recipes stays compatible but is rate-limited per client IP."""
    limited = db_app_factory(RATE_LIMIT_ENABLED="true", RATE_LIMIT_MAX_REQUESTS="1")
    client = limited.test_client()
    recipe = {
        "name": "Ограниченный рецепт",
        "ingredients": "молоко",
        "instructions": "Смешать.",
        "difficulty_level": "easy",
    }

    assert client.post("/recipes", json=recipe).status_code == 201
    blocked = client.post("/recipes", json=recipe)
    assert blocked.status_code == 429
    assert "error" in blocked.get_json()


def test_legacy_multi_user_routes_are_disabled_by_default():
    """A fresh deployment must not expose other users through the old routes."""
    app = create_app(
        Settings(
            {"JWT_SECRET": "test-jwt-secret-not-for-production-use", "AUTO_INIT_SCHEMA": "false"}
        )
    )
    client = app.test_client()

    assert client.get("/fridge_items").status_code == 404
    assert client.delete("/delete_expired_products").status_code == 404
    assert client.post("/user_preferences", json={"user_id": 1}).status_code == 404
    assert client.put("/recipes/1", json={"name": "x"}).status_code == 404
    assert client.delete("/recipes/1").status_code == 404
    assert (
        client.post(
            "/recipes",
            json={
                "name": "x",
                "ingredients": "y",
                "instructions": "z",
                "difficulty_level": "easy",
            },
        ).status_code
        == 404
    )


def test_request_body_size_limit_returns_json_413():
    app = create_app(
        Settings(
            {
                "JWT_SECRET": "test-jwt-secret-not-for-production-use",
                "AUTO_INIT_SCHEMA": "false",
                "MAX_CONTENT_LENGTH": "10",
            }
        )
    )
    client = app.test_client()

    response = client.post(
        "/register",
        json={"username": "x", "email": "x@example.com", "password": "sup3r-secret-password"},
    )

    assert response.status_code == 413
    assert "error" in response.get_json()


def test_rate_limit_does_not_trust_forwarded_for_by_default(db_app_factory):
    """A direct client cannot rotate X-Forwarded-For to escape the login limiter."""
    limited = db_app_factory(RATE_LIMIT_ENABLED="true", RATE_LIMIT_MAX_REQUESTS="1")
    client = limited.test_client()

    def register(number: int, forwarded: str):
        return client.post(
            "/register",
            json={
                "username": f"spoof{number}",
                "email": f"spoof{number}@example.com",
                "password": "sup3r-secret-password",
            },
            headers={"X-Forwarded-For": forwarded},
        )

    assert register(1, "10.0.0.1").status_code == 201
    assert register(2, "10.0.0.2").status_code == 429
