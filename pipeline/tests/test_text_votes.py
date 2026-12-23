import numpy as np

from src.text_votes import text_votes

# Three coded laws (two civil, one finance) and two without a code.
LAWS = {
    "abgabeno": {"jurabk": "AO", "main_group": 6},
    "bgb": {"jurabk": "BGB", "main_group": 4},
    "notice_a": {"jurabk": "NA", "main_group": None},
    "notice_b": {"jurabk": "NB", "main_group": None},
    "stgb": {"jurabk": "StGB", "main_group": 4},
}
SLUGS = sorted(LAWS)

_raw = np.array([
    [0.0, 1.0, 0.0],    # abgabeno
    [1.0, 0.0, 0.0],    # bgb
    [0.9, 0.1, 0.0],    # notice_a: next to bgb
    [0.9, 0.12, 0.0],   # notice_b: even closer to notice_a than to any coded law
    [0.8, 0.0, 0.6],    # stgb
], dtype=np.float32)
EMBEDDINGS = _raw / np.linalg.norm(_raw, axis=1, keepdims=True)


def test_only_laws_without_a_code_get_votes():
    votes = text_votes(SLUGS, EMBEDDINGS, LAWS, k=2, jurisdiction="de-bund")
    assert set(votes) == {"de-bund/NA", "de-bund/NB"}


def test_votes_come_from_coded_laws_only():
    # notice_b's nearest law is notice_a, which has no domain to offer: with
    # k=1 the vote must still be the nearest *coded* law, bgb (group 4).
    votes = text_votes(SLUGS, EMBEDDINGS, LAWS, k=1, jurisdiction="de-bund")
    assert votes["de-bund/NB"] == {"4": 1.0}


def test_shares_sum_to_one_and_split_by_group():
    votes = text_votes(SLUGS, EMBEDDINGS, LAWS, k=3, jurisdiction="de-bund")
    assert votes["de-bund/NA"] == {"4": 2 / 3, "6": 1 / 3}


def test_k_is_clamped_to_the_coded_laws():
    votes = text_votes(SLUGS, EMBEDDINGS, LAWS, k=10, jurisdiction="de-bund")
    assert sum(votes["de-bund/NA"].values()) == 1.0


def test_no_coded_law_gives_empty_votes():
    laws = {s: {**meta, "main_group": None} for s, meta in LAWS.items()}
    votes = text_votes(SLUGS, EMBEDDINGS, laws, k=2, jurisdiction="de-bund")
    assert len(votes) == 5
    assert all(v == {} for v in votes.values())


def test_no_uncoded_law_gives_nothing():
    laws = {s: {**meta, "main_group": 4} for s, meta in LAWS.items()}
    assert text_votes(SLUGS, EMBEDDINGS, laws, k=2, jurisdiction="de-bund") == {}
