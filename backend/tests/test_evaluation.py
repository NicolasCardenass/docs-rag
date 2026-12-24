import json
from pathlib import Path

import pytest

from docs_rag.config import Settings
from docs_rag.evaluation import (
    DEFAULT_DIR,
    CaseResult,
    EvalCase,
    evaluate,
    keyword_coverage,
    main,
    summarize,
)


def case_result(rank: int | None, cited: bool, coverage: float) -> CaseResult:
    return CaseResult("q", "a.md", ["a.md"], rank, cited, cited, coverage, "answer")


def unanswerable_result(cited: bool) -> CaseResult:
    return CaseResult("q", None, ["a.md"], None, False, cited, 1.0, "answer")


def test_keyword_coverage_is_case_insensitive() -> None:
    assert keyword_coverage("Direct Current flows", ["direct current", "AC"]) == 0.5
    assert keyword_coverage("anything", []) == 1.0


def test_summary_metrics() -> None:
    results = [case_result(1, True, 1.0), case_result(2, False, 0.5), case_result(None, False, 0)]

    summary = summarize(results, chunks=9, top_k=3, embedder="e", model="m")

    assert summary.cases == 3
    assert summary.unanswerable == 0
    assert summary.hit_rate == pytest.approx(2 / 3)
    assert summary.mrr == pytest.approx((1 + 0.5) / 3)
    assert summary.citation_accuracy == pytest.approx(1 / 3)
    assert summary.keyword_coverage == pytest.approx(0.5)
    assert summary.false_refusals == pytest.approx(2 / 3)
    assert summary.refusal_accuracy is None


def test_unanswerable_questions_only_count_for_refusal_accuracy() -> None:
    results = [
        case_result(1, True, 0.5),
        unanswerable_result(cited=False),
        unanswerable_result(cited=False),
        unanswerable_result(cited=True),
    ]

    summary = summarize(results, chunks=9, top_k=3, embedder="e", model="m")

    assert (summary.cases, summary.unanswerable) == (4, 3)
    assert summary.hit_rate == summary.mrr == summary.citation_accuracy == 1.0
    assert summary.keyword_coverage == 0.5
    assert summary.false_refusals == 0.0
    assert summary.refusal_accuracy == pytest.approx(2 / 3)


def test_bundled_question_set(tmp_path: Path) -> None:
    cases = [
        EvalCase.model_validate(c) for c in json.loads((DEFAULT_DIR / "questions.json").read_text())
    ]
    corpus = {path.name for path in (DEFAULT_DIR / "corpus").iterdir()}
    assert {c.expected_source for c in cases if c.expected_source} == corpus  # no typos or gaps
    settings = Settings(_env_file=None, data_dir=tmp_path)  # type: ignore[call-arg]

    results, summary = evaluate(DEFAULT_DIR / "corpus", cases, settings, top_k=3)

    assert len(results) == len(cases)
    # With few chunks, top-k search returns everything and the hit rate cannot fail.
    assert summary.chunks >= 5 * summary.top_k
    assert summary.unanswerable >= 5
    # Floors just below the measured values (71% and 90%), to catch regressions.
    assert summary.hit_rate >= 0.7
    assert summary.refusal_accuracy is not None
    assert summary.refusal_accuracy >= 0.9
    assert summary.embedder.startswith("mock:")


def test_cli_writes_report_and_enforces_minimum(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.chdir(tmp_path)  # ignore any developer .env file
    report = tmp_path / "report.json"

    assert main(["--json", str(report), "--min-hit-rate", "0.5"]) == 0
    output = capsys.readouterr().out
    assert "Hit rate@4" in output
    assert "Refusal accuracy" in output
    assert json.loads(report.read_text())["summary"]["cases"] == 34

    assert main(["--top-k", "1", "--min-hit-rate", "1.01"]) == 1
