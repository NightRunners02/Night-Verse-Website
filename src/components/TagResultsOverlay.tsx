import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Hash, Loader2, Play, SearchX, X } from "lucide-react";
import { motion } from "motion/react";
import { fetchContentByTag } from "../lib/firestoreService.js";
import { getMediaImageCandidates } from "../lib/firestoreMedia.js";
import { ResolvedImg, ResolvedVideoThumb } from "./ResolvedMedia.js";

interface TagResultsOverlayProps {
  tag: string;
  currentUserId?: string | null;
  isStaff: boolean;
  onBack: () => void;
  onCloseAll: () => void;
  onSelectContent: (entry: { type: "blog" | "photo" | "video"; item: any }) => void;
  brandMark?: React.ReactNode;
}

export const TagResultsOverlay: React.FC<TagResultsOverlayProps> = ({
  tag,
  currentUserId,
  isStaff,
  onBack,
  onCloseAll,
  onSelectContent,
  brandMark,
}) => {
  const [results, setResults] = useState<{ type: "blog" | "photo" | "video"; item: any }[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<"ALL" | "photo" | "video" | "blog">("ALL");

  const cleanTag = useMemo(() => String(tag || "").trim().replace(/^#/, ""), [tag]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFilterType("ALL");
    fetchContentByTag(cleanTag, currentUserId, isStaff)
      .then((items) => {
        if (active) setResults(items);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [cleanTag, currentUserId, isStaff]);

  const filtered = useMemo(() => {
    if (filterType === "ALL") return results;
    return results.filter((r) => r.type === filterType);
  }, [results, filterType]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/95 backdrop-blur-xl p-0 sm:p-6 overflow-hidden"
    >
      <motion.div
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 24, opacity: 0 }}
        className="w-full max-w-6xl h-full sm:h-[85vh] bg-slate-900 border-0 sm:border border-slate-800 sm:rounded-[28px] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-slate-100 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Kembali</span>
            </button>
            {brandMark && <div className="hidden sm:flex shrink-0">{brandMark}</div>}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <Hash className="w-4 h-4 text-purple-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-extrabold text-white font-space truncate">
                  {cleanTag}
                </h3>
              </div>
              <p className="text-[10px] text-slate-400 font-mono">
                {loading ? "Mencari di database..." : `${results.length} konten ditemukan`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCloseAll}
            className="p-2 rounded-full bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
            title="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter bar */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-800/70 bg-slate-950/30 flex items-center gap-2 overflow-x-auto shrink-0">
          {(
            [
              { id: "ALL", label: `Semua (${results.length})` },
              { id: "photo", label: `Foto (${results.filter((r) => r.type === "photo").length})` },
              { id: "video", label: `Video (${results.filter((r) => r.type === "video").length})` },
              { id: "blog", label: `Blog (${results.filter((r) => r.type === "blog").length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap transition-colors border cursor-pointer ${
                filterType === tab.id
                  ? "bg-purple-600/25 border-purple-500/60 text-purple-200"
                  : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 custom-scrollbar">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-24 gap-3 text-slate-400">
              <Loader2 className="w-7 h-7 animate-spin text-purple-400" />
              <p className="text-xs font-mono">Memuat konten untuk #{cleanTag}...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 px-4 text-center bg-slate-950/30 border border-dashed border-slate-800 rounded-2xl">
              <SearchX className="w-9 h-9 text-slate-600 mb-3" />
              <p className="text-sm font-bold text-slate-200">Tidak ada konten untuk #{cleanTag}</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                Belum ada konten yang dapat Anda akses dengan tag ini.
              </p>
              <button
                type="button"
                onClick={onBack}
                className="mt-4 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Kembali ke Lightbox
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {filtered.map((entry) => {
                const { type, item } = entry;
                const candidates = getMediaImageCandidates(item, type);
                return (
                  <button
                    key={`${type}-${item.id}`}
                    type="button"
                    onClick={() => onSelectContent(entry)}
                    className="group text-left bg-slate-950/60 border border-slate-800 hover:border-purple-500/60 rounded-2xl overflow-hidden transition-all active:scale-[0.98] flex flex-col cursor-pointer"
                  >
                    <div className="relative aspect-[3/4] w-full bg-slate-950 overflow-hidden">
                      {candidates.length > 0 ? (
                        <ResolvedImg
                          src={candidates[0]}
                          fallbackSrcs={candidates.slice(1)}
                          alt={item.title || cleanTag}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          placeholderClassName="w-full h-full flex items-center justify-center bg-slate-950 text-slate-600 p-2 text-center"
                        />
                      ) : type === "video" && item.url ? (
                        <ResolvedVideoThumb
                          src={item.url}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-600 text-xs font-mono">
                          {type.toUpperCase()}
                        </div>
                      )}
                      <span
                        className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                          type === "blog"
                            ? "bg-cyan-950/90 text-cyan-300 border border-cyan-800/50"
                            : type === "video"
                            ? "bg-indigo-950/90 text-indigo-300 border border-indigo-800/50"
                            : "bg-purple-950/90 text-purple-300 border border-purple-800/50"
                        }`}
                      >
                        {type}
                      </span>
                      {type === "video" && (
                        <span className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-purple-600/90 text-white flex items-center justify-center shadow-lg">
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 min-w-0">
                      <p className="text-xs font-bold text-slate-100 truncate">
                        {item.title || "Untitled"}
                      </p>
                      <p className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                        @{item.authorName || "Creator"}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
