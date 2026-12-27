from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from docs_rag.config import Settings
from docs_rag.documents import DocumentRepository
from docs_rag.main import create_app
from docs_rag.store import ChromaVectorStore

TEXT = (
    "Docs RAG indexes documents for question answering.\n\n"
    "Each document is split into chunks, embedded and stored in a vector database."
)


def upload(client: TestClient, filename: str, content: bytes) -> dict[str, object]:
    response = client.post("/documents", files={"file": (filename, content)})
    assert response.status_code == 201, response.text
    body: dict[str, object] = response.json()
    return body


def test_upload_indexes_document(client: TestClient) -> None:
    body = upload(client, "intro.md", TEXT.encode())

    assert body["filename"] == "intro.md"
    assert body["media_type"] == "text/markdown"
    assert body["pages"] == 1
    assert isinstance(body["chunks"], int)
    assert body["chunks"] >= 1
    assert body["size_bytes"] == len(TEXT.encode())
    assert isinstance(body["id"], str)


def test_list_get_and_delete(client: TestClient) -> None:
    first = upload(client, "a.txt", b"First document.")
    second = upload(client, "b.txt", b"Second document.")

    listed = client.get("/documents").json()
    assert [doc["id"] for doc in listed] == [second["id"], first["id"]]  # newest first

    assert client.get(f"/documents/{first['id']}").json()["filename"] == "a.txt"

    assert client.delete(f"/documents/{first['id']}").status_code == 204
    assert client.get(f"/documents/{first['id']}").status_code == 404
    assert client.delete(f"/documents/{first['id']}").status_code == 404
    assert [doc["id"] for doc in client.get("/documents").json()] == [second["id"]]


def test_deleting_a_document_removes_its_chunks(client: TestClient) -> None:
    document = upload(client, "a.txt", TEXT.encode())
    service = client.app.state.document_service  # type: ignore[attr-defined]
    store = service._store

    assert store.count(document["id"]) == document["chunks"]
    client.delete(f"/documents/{document['id']}")
    assert store.count(document["id"]) == 0


@pytest.mark.parametrize(
    ("filename", "content", "status", "detail"),
    [
        ("slides.pptx", b"data", 415, "Unsupported file type"),
        ("empty.txt", b"   ", 422, "No extractable text"),
        ("broken.pdf", b"%PDF-1.7 not a pdf", 422, "Could not read PDF"),
    ],
)
def test_upload_errors(
    client: TestClient, filename: str, content: bytes, status: int, detail: str
) -> None:
    response = client.post("/documents", files={"file": (filename, content)})

    assert response.status_code == status
    assert detail in response.json()["detail"]
    assert client.get("/documents").json() == []


def test_a_failure_while_indexing_leaves_no_partial_document(
    client: TestClient, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    kept = upload(client, "a.txt", TEXT.encode())
    store = client.app.state.document_service._store  # type: ignore[attr-defined]
    add = store._collection.add
    counts: list[int] = []

    def fail_on_second_batch(**kwargs: Any) -> None:
        if counts:
            counts.append(store.count())
            raise RuntimeError("disk full")
        add(**kwargs)
        counts.append(store.count())

    monkeypatch.setattr(store._collection, "add", fail_on_second_batch)
    text = b"Inverters convert direct current. " * 8000  # more than one batch
    with pytest.raises(RuntimeError, match="disk full"):
        client.post("/documents", files={"file": ("big.txt", text)})

    assert len(counts) == 2
    assert counts[1] > store.count() == kept["chunks"]
    assert client.get("/documents").json() == [kept]
    assert DocumentRepository(settings.data_dir / "documents.json").get(str(kept["id"]))


def test_chunks_that_could_not_be_deleted_are_never_found(
    client: TestClient, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """On a full disk, neither the upload nor its cleanup nor a deletion can finish."""

    def fail(*_: object, **__: object) -> None:
        raise RuntimeError("disk full")

    kept = upload(client, "solar.txt", b"Solar panels convert light.")
    deleted = upload(client, "wind.txt", b"Wind turbines convert wind.")
    store = client.app.state.document_service._store  # type: ignore[attr-defined]
    with monkeypatch.context() as patch:
        patch.setattr(store._collection, "delete", fail)
        assert client.delete(f"/documents/{deleted['id']}").status_code == 204
        patch.setattr(DocumentRepository, "add", fail)
        with pytest.raises(RuntimeError, match="disk full"):
            client.post("/documents", files={"file": ("hydro.txt", b"Water turbines.")})
    assert store.count() == 3

    results = client.post("/search", json={"query": "wind and water turbines"}).json()["results"]
    assert [result["document_id"] for result in results] == [kept["id"]]
    chosen = {"query": "wind turbines", "document_ids": [deleted["id"]]}
    assert client.post("/search", json=chosen).json()["results"] == []

    with monkeypatch.context() as patch:
        patch.setattr(ChromaVectorStore, "count", fail)
        create_app(settings)  # The disk is still full, but the server starts.

    create_app(settings)  # The next start deletes them.
    assert store.count() == store.count(str(kept["id"])) == 1
    assert client.get("/documents").json() == [kept]


def test_rejects_files_over_the_size_limit(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, data_dir=tmp_path, max_upload_mb=1)  # type: ignore[call-arg]
    with TestClient(create_app(settings)) as client:
        response = client.post("/documents", files={"file": ("big.txt", b"a " * 600_000)})

    assert response.status_code == 413


def test_documents_persist_across_restarts(settings: Settings) -> None:
    with TestClient(create_app(settings)) as client:
        document = upload(client, "a.txt", TEXT.encode())

    with TestClient(create_app(settings)) as client:
        assert [doc["id"] for doc in client.get("/documents").json()] == [document["id"]]
