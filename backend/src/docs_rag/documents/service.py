"""Document ingestion use cases: upload, list and delete."""

import logging
import uuid
from datetime import UTC, datetime

from docs_rag.documents.repository import DocumentRecord, DocumentRepository
from docs_rag.embeddings import Embedder
from docs_rag.ingestion import chunk_document, extract_text
from docs_rag.store import VectorStore

logger = logging.getLogger(__name__)


class DocumentTooLargeError(Exception):
    def __init__(self, size: int, limit: int) -> None:
        super().__init__(f"File is {size} bytes; the limit is {limit} bytes")


class DocumentService:
    """Coordinates extraction, chunking, embedding and storage of documents.

    A document exists while it is in the repository: it is added there after
    its chunks and removed before them. Chunks left behind by an operation
    that stopped halfway are never searched, and ``remove_leftovers`` deletes
    them.
    """

    def __init__(
        self,
        repository: DocumentRepository,
        store: VectorStore,
        embedder: Embedder,
        *,
        chunk_size: int,
        chunk_overlap: int,
        max_upload_bytes: int,
    ) -> None:
        self._repository = repository
        self._store = store
        self._embedder = embedder
        self._chunk_size = chunk_size
        self._chunk_overlap = chunk_overlap
        self._max_upload_bytes = max_upload_bytes

    def ingest(self, filename: str, data: bytes) -> DocumentRecord:
        """Index a file so it can be searched.

        Raises:
            DocumentTooLargeError: the file exceeds the configured limit.
            docs_rag.ingestion.ExtractionError: the file cannot be read.
            docs_rag.embeddings.EmbeddingError: the embedding provider failed.
        """
        if len(data) > self._max_upload_bytes:
            raise DocumentTooLargeError(len(data), self._max_upload_bytes)

        document = extract_text(filename, data)
        chunks = chunk_document(document, self._chunk_size, self._chunk_overlap)
        embeddings = self._embedder.embed_documents([chunk.text for chunk in chunks])

        record = DocumentRecord(
            id=uuid.uuid4().hex,
            filename=filename,
            media_type=document.media_type,
            size_bytes=len(data),
            pages=len(document.pages),
            chunks=len(chunks),
            created_at=datetime.now(UTC),
        )
        try:
            self._store.add_chunks(record.id, filename, chunks, embeddings)
            self._repository.add(record)
        except Exception:
            self._delete_chunks(record.id)
            raise
        return record

    def list(self) -> list[DocumentRecord]:
        return self._repository.list()

    def get(self, document_id: str) -> DocumentRecord | None:
        return self._repository.get(document_id)

    def delete(self, document_id: str) -> bool:
        """Remove a document and its chunks. Returns False if it did not exist."""
        if not self._repository.delete(document_id):
            return False
        self._delete_chunks(document_id)
        return True

    def remove_leftovers(self) -> None:
        """Delete chunks of documents that are not in the repository.

        Call it before serving requests: an upload in progress has such chunks.
        They do no harm, so a failure (the disk may still be full) is only logged.
        """
        listed = {record.id: record.chunks for record in self._repository.list()}
        try:
            if self._store.count() == sum(listed.values()):
                return
            leftovers = self._store.document_ids() - listed.keys()
        except Exception:
            logger.exception("Could not look for leftover chunks")
            return
        for document_id in leftovers:
            self._delete_chunks(document_id)

    def _delete_chunks(self, document_id: str) -> None:
        """Delete chunks that no search can reach any more, so a failure is not an error."""
        try:
            self._store.delete_document(document_id)
        except Exception:
            logger.exception("Could not delete the chunks of document %s", document_id)
