export default function SectionDivider() {
  return (
    <div className="w-full max-w-7xl mx-auto px-6 flex items-center justify-center py-4 select-none pointer-events-none">
      <div className="flex-1 h-[1px] bg-white/10" />
      <div className="px-6 text-terminal-green/60 font-mono text-sm tracking-widest">
        {"//"}
      </div>
      <div className="flex-1 h-[1px] bg-white/10" />
    </div>
  );
}
