import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api, type UploadedDocument } from "../../lib/api";
import { Banner, Spinner } from "../../components/ui";
import { stashFirstMessage } from "../../lib/firstMessage";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export default function DocumentsPage() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listDocuments();
      setDocuments(res.documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load uploaded documents.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const handleUploadFile = (file: File) => {
    setUploading(true);
    setError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result);
        const session = await api.createSession();
        stashFirstMessage(session.id, {
          upload: { name: file.name, dataUrl },
        });
        navigate(`/sessions/${session.id}`);
      } catch (err) {
        setUploading(false);
        setError(err instanceof Error ? err.message : "Could not process uploaded file.");
      }
    };
    reader.onerror = () => {
      setUploading(false);
      setError("Could not read local file.");
    };
    reader.readAsDataURL(file);
  };

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center text-sm text-[#cfc6b8]">
        <Spinner /> <span className="ml-2">Retrieving uploaded study documents…</span>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
            Study Documents
          </h1>
          <p className="mt-1 text-sm text-[#cfc6b8]">
            Worksheets, textbook captures, and PDFs you have uploaded for study sessions.
          </p>
        </div>

        <div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-400/15 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-400/25 disabled:opacity-50"
          >
            <span>📎</span> {uploading ? "Uploading & Analyzing…" : "Upload Document"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleUploadFile(file);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {error && <Banner tone="error">{error}</Banner>}

      {documents.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#2b2924]/60 p-8 text-center backdrop-blur-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/5 text-3xl">
            📄
          </div>
          <h2 className="mt-4 text-lg font-bold text-[#f0ead9]">No documents uploaded yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#cfc6b8]">
            Upload a worksheet, textbook photo, or PDF to study with your teacher. Your teacher
            will extract the questions and work through them with you on the chalkboard.
          </p>
          <div className="mt-6">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-full bg-[#f6c453] px-6 py-2.5 text-sm font-bold text-[#201a14] shadow-md transition-transform hover:scale-105"
            >
              Upload a study document
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {documents.map((doc) => {
            const isPdf = doc.mimeType === "application/pdf" || doc.fileName.endsWith(".pdf");
            return (
              <div
                key={doc.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/5 p-4 transition-all hover:border-white/20"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-2xl">{isPdf ? "📑" : "🖼️"}</span>
                    <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] uppercase font-semibold text-[#cfc6b8]">
                      {doc.subject}
                    </span>
                  </div>

                  <h2 className="mt-3 font-semibold text-sm text-[#f4f7f2] truncate" title={doc.fileName}>
                    {doc.fileName}
                  </h2>

                  <p className="mt-1 text-xs text-[#cfc6b8]">
                    Lesson: <span className="text-[#f0ead9]">{doc.sessionTitle}</span>
                  </p>

                  {doc.previewText && (
                    <p className="mt-2 line-clamp-3 rounded bg-black/25 p-2 text-xs text-[#cfc6b8]">
                      {doc.previewText}
                    </p>
                  )}
                </div>

                <div className="mt-4 border-t border-white/10 pt-3">
                  <div className="flex justify-between text-[11px] text-[#cfc6b8]">
                    <span>{new Date(doc.createdAt).toLocaleDateString()}</span>
                    {doc.sizeBytes > 0 && <span>{formatBytes(doc.sizeBytes)}</span>}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <a
                      href={`/api/sessions/${doc.sessionId}/document/raw`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-[#f0ead9] hover:bg-white/10"
                    >
                      View Original
                    </a>
                    <Link
                      to={`/sessions/${doc.sessionId}`}
                      className="rounded-full border border-amber-300/40 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/25"
                    >
                      Open Lesson
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
