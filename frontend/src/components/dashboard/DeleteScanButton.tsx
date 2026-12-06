"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Loader2 } from "lucide-react";

export default function DeleteScanButton({ scanId }: { scanId: string }) {
  const router = useRouter();
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/scans/${scanId}`, { method: "DELETE" });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleDelete}
      disabled={isDeleting}
      title="Delete scan run"
      aria-label={`Delete scan run ${scanId.slice(0, 8)}`}
      className="p-1.5 rounded border border-white/10 text-white/40 hover:text-[#ff5f56] hover:border-[#ff5f56]/40 hover:bg-[#ff5f56]/10 transition-colors disabled:opacity-50"
    >
      {isDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
    </button>
  );
}
