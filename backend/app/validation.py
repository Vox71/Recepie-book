"""Input validation helpers (CONTRIBUTION.md §5).

Every value coming from a client passes through these functions; failures raise
``BadRequest`` which the API layer renders as HTTP 400 with ``{"error": ...}``.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Any, Sequence

from flask import request

from .errors import BadRequest

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
MAX_SHORT_FIELD_LENGTH = 255
MAX_TEXT_FIELD_LENGTH = 10000
MAX_LIST_LENGTH = 100
MIN_PASSWORD_LENGTH = 8
# The limits below mirror the column types declared in app/schema.sql
#, so oversized input fails with 400 instead of a database
# error:
MAX_USERNAME_LENGTH = 80  # users.username
MAX_EMAIL_LENGTH = 120  # users.email
MAX_RECIPE_NAME_LENGTH = 200  # recipes.recipe_name
# recipes.instruction is text: the varchar(100) of the diagram could not hold a real
# instruction, so the API limit follows the column (and openapi.yaml) instead of the
# diagram. Kept as a separate name because it reads better at the call site.
MAX_INSTRUCTION_LENGTH = MAX_TEXT_FIELD_LENGTH  # recipes.instruction
MAX_DIFFICULTY_LENGTH = 50  # recipes.difficulty_level
MAX_PRODUCT_NAME_LENGTH = 100  # fridge_items.product_name
MAX_TERM_LENGTH = 100  # user_allergy_preferences.allergy_name
# A recipe declares its time in minutes (recipes.cooking_time_minutes); a timer counts
# seconds, so a step like "варить 90 секунд" is expressible.  A day is the upper bound:
# anything longer is a reminder, not a cooking timer.
MIN_COOKING_TIME_MINUTES = 1  # recipes.cooking_time_minutes
MAX_COOKING_TIME_MINUTES = 1440  # recipes.cooking_time_minutes
MAX_TIMER_DURATION_SECONDS = 86400  # timers.duration_seconds
MAX_TIMER_LABEL_LENGTH = 100  # timers.label
# Guards the table against a client that starts timers in a loop: the list behind
# GET /timers/active is meant to be read by a human, not paginated.
MAX_ACTIVE_TIMERS = 20
# Pagination of list endpoints (CONTRIBUTION.md §4): a page is at most 200 rows, so a
# client cannot ask for all 147 000 imported recipes by accident (openapi.yaml).
DEFAULT_PAGE_LIMIT = 50
MAX_PAGE_LIMIT = 200
MAX_PAGE_OFFSET = 1_000_000
# ?search= of GET /recipes: longer input is a client mistake, not a query.
MAX_SEARCH_LENGTH = 200


def json_object_body() -> dict:
    """Return the request body as a JSON object or fail with 400."""
    payload = request.get_json(silent=True)
    if payload is None:
        raise BadRequest("Request body must be a valid JSON object")
    if not isinstance(payload, dict):
        raise BadRequest("Request body must be a JSON object")
    return payload


def json_array_body() -> list:
    """Return the request body as a JSON array or fail with 400."""
    payload = request.get_json(silent=True)
    if payload is None:
        raise BadRequest("Request body must be a valid JSON array")
    if not isinstance(payload, list):
        raise BadRequest("Request body must be a JSON array")
    return payload


def require_string(
    data: dict,
    field: str,
    *,
    max_length: int = MAX_SHORT_FIELD_LENGTH,
    min_length: int = 1,
) -> str:
    """Return a non-empty trimmed string field."""
    value = data.get(field)
    if value is None:
        raise BadRequest(f"Field '{field}' is required")
    if not isinstance(value, str):
        raise BadRequest(f"Field '{field}' must be a string")
    value = value.strip()
    if len(value) < min_length:
        raise BadRequest(f"Field '{field}' must be at least {min_length} characters long")
    if len(value) > max_length:
        raise BadRequest(f"Field '{field}' must be at most {max_length} characters long")
    return value


def optional_string(
    data: dict, field: str, *, max_length: int = MAX_TEXT_FIELD_LENGTH
) -> str | None:
    """Return an optional trimmed string field."""
    value = data.get(field)
    if value is None:
        return None
    if not isinstance(value, str):
        raise BadRequest(f"Field '{field}' must be a string")
    value = value.strip()
    if len(value) > max_length:
        raise BadRequest(f"Field '{field}' must be at most {max_length} characters long")
    return value or None


def require_email(data: dict, field: str = "email") -> str:
    """Return a normalized e-mail address."""
    value = require_string(data, field, max_length=MAX_EMAIL_LENGTH).lower()
    if not EMAIL_PATTERN.match(value):
        raise BadRequest("Field 'email' must be a valid e-mail address")
    return value


def require_positive_int(data: dict, field: str) -> int:
    """Return an integer field greater than zero (booleans are rejected)."""
    value = data.get(field)
    if value is None:
        raise BadRequest(f"Field '{field}' is required")
    if isinstance(value, bool) or not isinstance(value, int):
        raise BadRequest(f"Field '{field}' must be an integer")
    if value <= 0:
        raise BadRequest(f"Field '{field}' must be greater than zero")
    return value


def require_choice(data: dict, field: str, choices: Sequence[str]) -> str:
    """Return a string field that must be one of ``choices``.

    Used by ``PUT /recipes/{id}/rating``: the vocabulary (``like``/``dislike``) lives in
    one place instead of being compared with string literals in the API layer.
    """
    value = data.get(field)
    if value is None:
        raise BadRequest(f"Field '{field}' is required")
    if not isinstance(value, str):
        raise BadRequest(f"Field '{field}' must be a string")
    value = value.strip()
    if value not in choices:
        raise BadRequest(f"Field '{field}' must be one of: {', '.join(choices)}")
    return value


def require_int_in_range(data: dict, field: str, *, minimum: int, maximum: int) -> int:
    """Return a required integer field inside ``[minimum, maximum]``.

    The bounds are the ones declared in ``openapi.yaml`` and in the schema (the CHECK
    constraints of ``recipes.cooking_time_minutes``/``timers.duration_seconds``), so an
    out-of-range value is a 400 instead of a database error.
    """
    value = data.get(field)
    if value is None:
        raise BadRequest(f"Field '{field}' is required")
    return _check_range(value, field, minimum=minimum, maximum=maximum)


def optional_int_in_range(data: dict, field: str, *, minimum: int, maximum: int) -> int | None:
    """Return an optional integer field inside ``[minimum, maximum]`` (``None`` if absent)."""
    value = data.get(field)
    if value is None:
        return None
    return _check_range(value, field, minimum=minimum, maximum=maximum)


def _check_range(value: Any, field: str, *, minimum: int, maximum: int) -> int:
    """Validate the type and the bounds of an integer field."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise BadRequest(f"Field '{field}' must be an integer")
    if value < minimum or value > maximum:
        raise BadRequest(f"Field '{field}' must be between {minimum} and {maximum}, got {value}")
    return value


def require_list_of_terms(data: dict, field: str, *, required: bool = True) -> list[str]:
    """Return a list of non-empty strings for the given field."""
    value = data.get(field)
    if value is None:
        if required:
            raise BadRequest(f"Field '{field}' is required")
        return []
    if not isinstance(value, list):
        raise BadRequest(f"Field '{field}' must be an array of strings")
    if len(value) > MAX_LIST_LENGTH:
        raise BadRequest(f"Field '{field}' must contain at most {MAX_LIST_LENGTH} items")
    terms: list[str] = []
    for item in value:
        if not isinstance(item, str):
            raise BadRequest(f"Field '{field}' must contain only strings")
        item = item.strip()
        if not item:
            raise BadRequest(f"Field '{field}' must not contain empty values")
        if len(item) > MAX_TERM_LENGTH:
            raise BadRequest(
                f"Items of '{field}' must be at most {MAX_TERM_LENGTH} characters long"
            )
        terms.append(item)
    return terms


def parse_terms(value: Any) -> list[str]:
    """Normalize a stored ``allergies``/``preferences`` value into a list of terms.

    ``users.allergies``/``users.preferences`` are comma separated strings
    (app/schema.sql); lists and mappings are still accepted so that values written
    by an older client keep working.
    """
    if value is None:
        return []
    if isinstance(value, str):
        return [part.strip() for part in value.split(",") if part.strip()]
    if isinstance(value, list):
        return [str(part).strip() for part in value if str(part).strip()]
    if isinstance(value, dict):
        return [str(key).strip() for key in value if str(key).strip()]
    return [str(value)]


def join_terms(terms: Sequence[str]) -> str | None:
    """Render terms as the comma separated text stored in ``users`` (``None`` if empty)."""
    return ", ".join(terms) if terms else None


def has_any_term(haystack: str, terms: Sequence[str]) -> bool:
    """True when ``haystack`` contains at least one of ``terms`` (case-insensitive)."""
    lowered = haystack.lower()
    return any(term.lower() in lowered for term in terms if term)


def query_int(name: str, *, default: int, minimum: int, maximum: int) -> int:
    """Return an integer query-string parameter inside ``[minimum, maximum]``.

    Used for pagination (``?limit=&offset=``): a missing parameter takes ``default``,
    anything that is not an integer or is out of range is a 400, never a 500.
    """
    raw = request.args.get(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError as exc:
        raise BadRequest(f"Query parameter '{name}' must be an integer") from exc
    if value < minimum or value > maximum:
        raise BadRequest(
            f"Query parameter '{name}' must be between {minimum} and {maximum}, got {value}"
        )
    return value


def query_string(name: str, *, max_length: int = MAX_SEARCH_LENGTH) -> str:
    """Return an optional trimmed query-string parameter.

    A missing parameter is an empty string; a value longer than ``max_length`` is a 400,
    so an oversized search does not reach the database.
    """
    raw = request.args.get(name)
    if raw is None:
        return ""
    value = raw.strip()
    if len(value) > max_length:
        raise BadRequest(f"Query parameter '{name}' must be at most {max_length} characters long")
    return value


def require_date(data: dict, field: str) -> date:
    """Return an ISO 8601 (``YYYY-MM-DD``) date field."""
    value = data.get(field)
    if value is None:
        raise BadRequest(f"Field '{field}' is required")
    if isinstance(value, date):
        return value
    if not isinstance(value, str):
        raise BadRequest(f"Field '{field}' must be a date in ISO 8601 format")
    try:
        return date.fromisoformat(value.strip())
    except ValueError as exc:
        raise BadRequest(f"Field '{field}' must be a date in ISO 8601 format") from exc
