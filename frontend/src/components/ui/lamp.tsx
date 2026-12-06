"use client";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export default function LampDemo() {
  return (
    <LampContainer>
      <motion.h1
        initial={{ opacity: 0.5, y: 40 }}
        whileInView={{ opacity: 1, y: 0 }}
        transition={{
          delay: 0.3,
          duration: 0.8,
          ease: "easeInOut",
        }}
        className="py-4 text-center text-4xl font-medium tracking-tight text-slate-200 md:text-7xl"
      >
        Build lamps <br /> the right way
      </motion.h1>
    </LampContainer>
  );
}

export const LampContainer = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => {
  return (
    <div
      className={cn(
        "relative flex min-h-screen flex-col items-center justify-center gap-8 overflow-hidden bg-background w-full rounded-md z-0 px-5",
        className
      )}
    >
      <motion.div
        initial={{ width: "12rem" }}
        whileInView={{ width: "24rem" }}
        transition={{
          delay: 0.3,
          duration: 0.8,
          ease: "easeInOut",
        }}
        className="h-0.5 max-w-[90%] bg-white/50"
      />

      <div className="relative z-10 flex flex-col items-center">
        {children}
      </div>
    </div>
  );
};
