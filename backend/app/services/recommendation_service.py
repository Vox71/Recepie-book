"""Recipe suggestions (expired products) and recommendations (fridge + profile)."""

from __future__ import annotations

import logging

from ..config import Settings
from ..db import Database
from ..errors import Unauthorized
from ..models import fridge as fridge_model
from ..models import generated as generated_model
from ..models import ratings as ratings_model
from ..models import recipes as recipes_model
from ..models import users as users_model
from ..validation import parse_terms
from . import allergen_service, ranking, smart_recommendation_service
from .missing_ingredients import attach_missing_ingredients
from .recipe_presenter import present_recipes

logger = logging.getLogger(__name__)

# A broken model artifact or an unexpected vector shape must not take the endpoint down:
# the baseline scorer below is the graceful-degradation path.
SMART_RECOMMENDATION_ERRORS = (KeyError, TypeError, AttributeError, ValueError, ZeroDivisionError)


def suggest_recipes(db: Database, user_id: int, settings: Settings) -> dict:
    """Suggest recipes that use up the expired products of the current user."""
    expired_rows = fridge_model.list_expired_items(db, user_id=user_id)
    if not expired_rows:
        return {"message": "No expired products found, nothing to suggest"}

    patterns = [f"%{row['product_name']}%" for row in expired_rows]
    found = recipes_model.find_recipes_with_ingredients(
        db, patterns, limit=settings.recommendations_limit
    )
    if not found:
        return {"message": "No recipes found for your expired products"}
    generated_model.record_generated(db, user_id, [int(row["id"]) for row in found])
    recipes = present_recipes(db, found)
    attach_missing_ingredients(
        recipes, [row["product_name"] for row in fridge_model.list_user_items(db, user_id)]
    )
    return {
        "message": f"Found {len(found)} recipe(s) to use up your expired products",
        "recipes": recipes,
    }


def recommend_recipes(db: Database, user_id: int, settings: Settings) -> dict:
    """Recommend recipes based on the fridge contents, allergies and preferences.

    With ``SMART_RECOMMENDATIONS_ENABLED`` the request is served by the stub ML module
    (``app/ml``), otherwise by the baseline scoring below; the answer has the same shape
    in both cases (openapi.yaml), so a client cannot tell the modes apart.
    """
    if settings.smart_recommendations_enabled:
        try:
            return smart_recommendation_service.recommend_recipes(db, user_id, settings)
        except SMART_RECOMMENDATION_ERRORS:
            logger.warning(
                "Smart recommendation pipeline failed, falling back to the baseline scorer",
                exc_info=True,
            )

    user = users_model.get_user_by_id(db, user_id)
    if user is None:
        raise Unauthorized("User from the token does not exist")

    items = fridge_model.list_user_items(db, user_id)
    if not items:
        return {
            "message": "Your fridge is empty, add products to get recommendations",
            "recipes": [],
        }

    # The normalized table is the source of truth; the text
    # column is kept as a fallback for rows written outside /user_preferences.
    allergies = users_model.list_user_allergies(db, user_id) or parse_terms(user["allergies"])
    preferences = parse_terms(user["preferences"])
    # The allergen filter reads recipe_ingredients (app/services/allergen_service.py), so
    # "кокосовое молоко" is not taken for milk and "гречневая мука" is not gluten.
    candidates, _rejected_by_allergy = allergen_service.filter_safe_recipes(
        db, recipes_model.list_all_recipes(db), allergies
    )
    if not candidates:
        return {"message": "No recipes match your allergies", "recipes": []}

    # Ratings of the token owner: a disliked recipe is not offered again, a liked one
    # gets a bonus in the baseline ranking.
    liked_ids = set(ratings_model.ids_by_value(db, user_id, "like"))
    disliked_ids = set(ratings_model.ids_by_value(db, user_id, "dislike"))
    candidates = [row for row in candidates if int(row["id"]) not in disliked_ids]
    if not candidates:
        return {
            "message": "Every recipe matching your fridge is rated as disliked",
            "recipes": [],
        }

    product_names = [row["product_name"] for row in items]
    # The ranking chain is built once per request: the algorithm comes from the
    # settings, the rating bonus is the last decorator (practice 6, variant 4).
    strategy = ranking.strategy_for(settings, liked_ids)
    scores = strategy.score(candidates, product_names, preferences)
    ranked = sorted(zip(candidates, scores), key=lambda pair: pair[1], reverse=True)
    matched = [(row, score) for row, score in ranked if score > 0]
    if not matched:
        return {"message": "No recipes matching your fridge were found", "recipes": []}

    selected = matched[: settings.recommendations_limit]
    generated_model.record_generated(db, user_id, [int(row["id"]) for row, _ in selected])
    recipes = present_recipes(db, [row for row, _ in selected])
    # The screen shows "докупить" next to every card, so the answer carries the missing
    # ingredients of each recipe (sprint 5, task 2).
    attach_missing_ingredients(recipes, product_names)
    return {
        "message": f"Recommended {len(selected)} recipe(s) based on your fridge, "
        "allergies and preferences",
        "recipes": recipes,
    }
