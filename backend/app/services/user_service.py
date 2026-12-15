"""User profile (allergies and preferences) business logic."""

from __future__ import annotations

from ..db import Database
from ..errors import BadRequest, Unauthorized
from ..models import users as users_model
from ..validation import join_terms, require_list_of_terms, require_positive_int
from . import profile_facade


def save_preferences(db: Database, payload: dict) -> dict:
    """Replace allergies and preferences of a user (``/user_preferences``).

    openapi.yaml notes that this endpoint is not protected by a token and takes
    ``user_id`` from the request body, therefore the value is validated against
    existing users. The text columns of ``users`` and the normalized rows of
    ``user_allergy_preferences`` are written in a single transaction.
    """
    user_id = require_positive_int(payload, "user_id")
    allergies = require_list_of_terms(payload, "allergies", required=False)
    preferences = require_list_of_terms(payload, "preferences", required=False)
    updated = users_model.replace_user_profile(
        db,
        user_id,
        allergies=join_terms(allergies),
        preferences=join_terms(preferences),
        allergy_terms=allergies,
    )
    if not updated:
        raise BadRequest(f"User {user_id} does not exist")
    return {"message": "Allergies and preferences updated successfully"}


def update_profile(db: Database, user_id: int, payload: dict) -> dict:
    """Replace the allergies and preferences of the token owner.

    The owner is passed by the API layer from the token; the body contains only the two
    lists. The answer is the same profile that ``GET /profile/preferences`` returns, so the
    client can update the form without a second request.
    """
    allergies = require_list_of_terms(payload, "allergies", required=False)
    preferences = require_list_of_terms(payload, "preferences", required=False)
    updated = users_model.replace_user_profile(
        db,
        user_id,
        allergies=join_terms(allergies),
        preferences=join_terms(preferences),
        allergy_terms=allergies,
    )
    if not updated:
        raise Unauthorized("User from the token does not exist")
    return profile_facade.preferences(db, user_id)
