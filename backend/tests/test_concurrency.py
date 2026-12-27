"""Requests that overlap an upload: each test holds the upload while it is being embedded."""

import threading
from collections.abc import Iterator, Sequence
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from docs_rag.config import Settings
from docs_rag.documents import DocumentRecord, DocumentRepository
from docs_rag.embeddings import MockEmbedder, Vector

TIMEOUT = 5.0


class HeldEmbedder(MockEmbedder):
    """Waits, before embedding documents, until the test lets it go on."""

    def __init__(self, uploads: int = 1) -> None:
        super().__init__()
        self.started = threading.Barrier(uploads + 1, timeout=TIMEOUT)
        self.release = threading.Event()
        self.released: list[bool] = []

    def embed_documents(self, texts: Sequence[str]) -> list[Vector]:
        self.started.wait()
        self.released.append(self.release.wait(TIMEOUT))
        return super().embed_documents(texts)


@pytest.fixture
def pool() -> Iterator[ThreadPoolExecutor]:
    with ThreadPoolExecutor() as executor:
        yield executor


def upload(client: TestClient, name: str) -> dict[str, object]:
    text = f"{name} says that inverters convert direct current. " * 200
    response = client.post("/documents", files={"file": (name, text.encode())})
    assert response.status_code == 201, response.text
    body: dict[str, object] = response.json()
    return body


def check_documents(client: TestClient, settings: Settings, expected: list[object]) -> None:
    """The API, the file and the index must have these documents, complete, and no other."""
    listed = client.get("/documents").json()
    saved = DocumentRepository(settings.data_dir / "documents.json").list()
    store = client.app.state.document_service._store  # type: ignore[attr-defined]

    assert sorted(doc["id"] for doc in listed) == sorted(map(str, expected))
    assert [doc.id for doc in saved] == [doc["id"] for doc in listed]
    assert [store.count(doc.id) for doc in saved] == [doc.chunks for doc in saved]
    assert store.count() == sum(doc.chunks for doc in saved)


def hold_uploads(client: TestClient, uploads: int = 1) -> HeldEmbedder:
    embedder = HeldEmbedder(uploads)
    client.app.state.document_service._embedder = embedder  # type: ignore[attr-defined]
    return embedder


def test_other_requests_do_not_wait_for_an_upload(
    client: TestClient, pool: ThreadPoolExecutor
) -> None:
    upload(client, "first.txt")
    embedder = hold_uploads(client)
    pending = pool.submit(upload, client, "second.txt")
    embedder.started.wait()

    assert client.get("/health").status_code == 200
    assert client.post("/search", json={"query": "inverters"}).json()["results"]
    embedder.release.set()

    pending.result()
    assert embedder.released == [True]  # it was still waiting after the other answers


def test_search_ignores_a_document_that_is_not_listed_yet(
    client: TestClient, pool: ThreadPoolExecutor, monkeypatch: pytest.MonkeyPatch
) -> None:
    stored, release = threading.Barrier(2, timeout=TIMEOUT), threading.Event()
    add = DocumentRepository.add

    def held_add(repository: DocumentRepository, record: DocumentRecord) -> None:
        stored.wait()
        release.wait(TIMEOUT)
        add(repository, record)

    monkeypatch.setattr(DocumentRepository, "add", held_add)
    pending = pool.submit(upload, client, "new.txt")
    stored.wait()

    query = {"query": "inverters"}
    assert client.post("/search", json=query).json()["results"] == []
    release.set()
    pending.result()
    assert client.post("/search", json=query).json()["results"]


def test_two_uploads_at_the_same_time(
    client: TestClient, settings: Settings, pool: ThreadPoolExecutor
) -> None:
    embedder = hold_uploads(client, uploads=2)
    pending = [pool.submit(upload, client, name) for name in ("a.txt", "b.txt")]
    embedder.started.wait()
    embedder.release.set()

    check_documents(client, settings, [upload.result()["id"] for upload in pending])


def test_a_delete_during_an_upload(
    client: TestClient, settings: Settings, pool: ThreadPoolExecutor
) -> None:
    old = upload(client, "old.txt")
    embedder = hold_uploads(client)
    pending = pool.submit(upload, client, "new.txt")
    embedder.started.wait()

    assert client.delete(f"/documents/{old['id']}").status_code == 204
    embedder.release.set()

    new = pending.result()
    assert embedder.released == [True]
    check_documents(client, settings, [new["id"]])
