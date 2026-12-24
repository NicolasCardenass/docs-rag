"use client";

import { useCallback, useState } from "react";
import type { DocumentRecord } from "@/lib/api";
import { Chat } from "./chat";
import { DocumentPanel } from "./document-panel";

/** Documents on the ground, conversation on the reading surface: side by side, or one above the
 * other on phones. */
export function Workspace() {
  const [documentCount, setDocumentCount] = useState(0);
  const onDocumentsChange = useCallback(
    (documents: DocumentRecord[]) => setDocumentCount(documents.length),
    [],
  );

  return (
    <div className="grid flex-1 grid-rows-[auto_1fr] md:grid-cols-[20rem_minmax(0,1fr)] md:grid-rows-1">
      <aside className="border-line min-w-0 max-md:border-b md:border-r">
        <DocumentPanel onDocumentsChange={onDocumentsChange} />
      </aside>
      <Chat hasDocuments={documentCount > 0} />
    </div>
  );
}
