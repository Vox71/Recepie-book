"""Component 2 of the stub module: vectorization ("преобразование текстов рецептов").

SBERT is the target vectorizer of the module. It is used
when the optional ML stack is installed and switched on (``EMBEDDINGS_ENABLED``, see
``app/embeddings.py``, which imports the heavy stack lazily) and otherwise falls back to
a sparse bag-of-lemmas vector.  The fallback keeps the endpoint runnable - and the test
suite deterministic - without ``torch``.

The trained TF-IDF model of ``app.ml.model`` is a third backend on the same sparse
vectors. When its artifact is loaded, every lemma weighs its IDF
instead of 1.0, so common ingredients stop dominating the answer.

The backends are substitutable: every backend is a
:class:`TextEncoder` with ``encode``, ``centroid`` and ``similarity``.  The pipeline gets
one encoder and never asks which backend it is.  The order of the choice stays explicit
and is reported in the statistics of a request:

1. SBERT, when it is switched on and available;
2. the trained model v1, when the artifact exists;
3. the bag-of-lemmas fallback, which needs nothing at all.
"""

from __future__ import annotations

import logging
import math
from abc import ABC, abstractmethod
from typing import TYPE_CHECKING, Sequence

from .. import embeddings
from ..config import Settings
from .preprocessing import lemmatize_terms

if TYPE_CHECKING:  # pragma: no cover - import for typing only, no runtime dependency
    from .model import TfidfModel

logger = logging.getLogger(__name__)

SPARSE_BACKEND = "sparse-bow"
TFIDF_BACKEND = "tf-idf-v1"
SBERT_BACKEND = "sbert"
EMBEDDING_ERRORS = (ImportError, OSError, RuntimeError, ValueError)

SparseVector = dict[str, float]
DenseVector = list[float]
Vector = SparseVector | DenseVector


class TextEncoder(ABC):
    """One vectorizer backend; all backends are interchangeable for the pipeline.

    The contract is the same for every implementation:

    * ``encode(texts)`` returns exactly one vector per input text, in the input order;
    * vectors of one call belong to one backend and can be compared with each other;
    * ``centroid`` of an empty list is ``{}``;
    * ``similarity`` is symmetric and returns a value in ``[0, 1]`` for the vectors of
      this encoder.
    """

    name: str = SPARSE_BACKEND

    @abstractmethod
    def encode(self, texts: Sequence[str]) -> list[Vector]:
        """Vectorize ``texts``, one vector per text."""

    def centroid(self, vectors: Sequence[Vector]) -> Vector:
        """Centroid of a vector set; delegates to the backend-agnostic helper."""
        return centroid(vectors)

    def similarity(self, left: Vector, right: Vector) -> float:
        """Cosine similarity of two vectors produced by this encoder."""
        return similarity(left, right)


class SparseBowEncoder(TextEncoder):
    """Bag-of-lemmas fallback: every lemma weighs 1.0 and needs no model."""

    name = SPARSE_BACKEND

    def encode(self, texts: Sequence[str]) -> list[Vector]:
        return [sparse_vector(text) for text in texts]


class TfidfEncoder(TextEncoder):
    """Trained TF-IDF model v1: every lemma weighs its IDF."""

    name = TFIDF_BACKEND

    def __init__(self, model: "TfidfModel") -> None:
        self._model = model

    def encode(self, texts: Sequence[str]) -> list[Vector]:
        return [self._model.vector(text) for text in texts]


class SbertEncoder(TextEncoder):
    """Sentence embeddings of the optional ML stack."""

    name = SBERT_BACKEND

    def __init__(self, model_name: str) -> None:
        self._model_name = model_name

    def encode(self, texts: Sequence[str]) -> list[Vector]:
        dense = embeddings.encode(list(texts), self._model_name)
        return [list(vector) for vector in dense]


class FallbackEncoder(TextEncoder):
    """Use the primary encoder and fall back to the next one on a model error.

    The SBERT stack is optional and may fail at runtime (missing model, broken install).
    The fallback is part of the encoder contract, so the pipeline does not need a
    ``try/except`` around vectorization, and ``name`` reports the backend actually used.
    """

    def __init__(self, primary: TextEncoder, fallback: TextEncoder) -> None:
        self._primary = primary
        self._fallback = fallback
        self._used = primary.name

    @property
    def name(self) -> str:
        """Backend that produced the latest vectors."""
        return self._used

    def encode(self, texts: Sequence[str]) -> list[Vector]:
        try:
            vectors = self._primary.encode(texts)
        except EMBEDDING_ERRORS:
            logger.warning(
                "SBERT vectorization failed, the module falls back to bag-of-words",
                exc_info=True,
            )
            self._used = self._fallback.name
            return self._fallback.encode(texts)
        self._used = self._primary.name
        return vectors


def encoder_for(settings: Settings, model: "TfidfModel | None" = None) -> TextEncoder:
    """Build the encoder of this installation: SBERT, then TF-IDF, then bag-of-lemmas."""
    sparse = SparseBowEncoder()
    fallback: TextEncoder = TfidfEncoder(model) if model is not None else sparse
    if settings.embeddings_enabled and embeddings.is_available():
        return FallbackEncoder(SbertEncoder(settings.embedding_model), fallback)
    return fallback


def sparse_vector(text: str) -> SparseVector:
    """Bag-of-lemmas vector of ``text``: every lemma of the text gets the weight 1.0."""
    return dict.fromkeys(lemmatize_terms([text]), 1.0)


def centroid(vectors: Sequence[Vector]) -> Vector:
    """Centroid of a vector set: the average of the training sample (empty set -> 0)."""
    if not vectors:
        return {}
    size = len(vectors)
    if isinstance(vectors[0], dict):
        total: SparseVector = {}
        for vector in vectors:
            for term, weight in vector.items():
                total[term] = total.get(term, 0.0) + weight
        return {term: weight / size for term, weight in total.items()}
    width = len(vectors[0])
    return [sum(float(vector[index]) for vector in vectors) / size for index in range(width)]


def similarity(left: Vector, right: Vector) -> float:
    """Cosine similarity of two vectors produced by the same backend."""
    if isinstance(left, dict) and isinstance(right, dict):
        return _sparse_cosine(left, right)
    if isinstance(left, list) and isinstance(right, list):
        return _dense_cosine(left, right)
    raise ValueError("Vector backends must not be mixed")


def _sparse_cosine(left: SparseVector, right: SparseVector) -> float:
    """Cosine similarity of two sparse vectors (the shorter one drives the product)."""
    if not left or not right:
        return 0.0
    if len(left) > len(right):
        left, right = right, left
    dot = sum(weight * right.get(term, 0.0) for term, weight in left.items())
    if dot == 0.0:
        return 0.0
    return dot / (_sparse_norm(left) * _sparse_norm(right))


def _sparse_norm(vector: SparseVector) -> float:
    """Euclidean norm of a sparse vector, never zero (protects the division)."""
    return math.sqrt(sum(weight * weight for weight in vector.values())) or 1.0


def _dense_cosine(left: DenseVector, right: DenseVector) -> float:
    """Cosine similarity of two dense vectors (the SBERT backend)."""
    left_norm = math.sqrt(sum(value * value for value in left)) or 1.0
    right_norm = math.sqrt(sum(value * value for value in right)) or 1.0
    dot = sum(left_value * right_value for left_value, right_value in zip(left, right))
    return dot / (left_norm * right_norm)
